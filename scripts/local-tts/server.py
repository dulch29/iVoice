"""Local Thai Expressive TTS Server (F5-TTS-Thai / ThonburianTTS) for Project iVoice.

Tuned for Windows + NVIDIA RTX 3050 6GB VRAM + 16GB RAM:
- Loads F5-TTS-Thai once in FP16 on CUDA (~4.0-4.5 GB VRAM)
- Serializes inference with asyncio.Lock to prevent 6GB VRAM OOM on parallel requests
- Frees CUDA cache after each generation
- Auto-routes reference voice clips from:
    1) scripts/local-tts/voices/<speaker>_<mood>.wav (+ .txt)
    2) scripts/local-tts/voices/<speaker>.wav (+ .txt)
    3) Built-in human Gemini reference WAVs already in public/audio/voices/
"""

from __future__ import annotations

import asyncio
import gc
import io
import os
from pathlib import Path
from typing import Literal

import numpy as np
import soundfile as sf
import torch
from fastapi import FastAPI, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field

REPO_ROOT = Path(__file__).resolve().parents[2]
LOCAL_VOICES_DIR = Path(__file__).resolve().parent / "voices"

# Out-of-the-box human Thai reference voices already shipped in public/audio/voices/
DEFAULT_REFS: dict[str, tuple[Path, str]] = {
    "narrator": (
        REPO_ROOT / "public" / "audio" / "voices" / "clubroom-404" / "open-0.wav",
        "ห้าทุ่มสี่สิบห้า คุณกับเพื่อนอีกสองคน มิ้นต์ กับ ไนท์ แอบขึ้นมาเคลียร์ของเก่าที่ห้องชมรมถ่ายภาพชั้นสี่ก่อนตึกปิด เพราะพรุ่งนี้เขาจะรื้อห้องนี้ทิ้งแล้ว",
    ),
    "mint": (
        REPO_ROOT / "public" / "audio" / "voices" / "apartment-904" / "open-1.wav",
        "ตื่นแล้วเหรอ ดื่มน้ำอุ่นก่อนสิ เมื่อกี้เธอนอนละเมอแรงมากเลยนะ ฉันเป็นห่วงเลยแวะขึ้นมาดูให้",
    ),
    "knight": (
        REPO_ROOT / "public" / "audio" / "voices" / "apartment-904" / "open-2.wav",
        "สวัสดีครับห้องเก้าศูนย์สี่ ผมรปภ.เอกนะครับ เห็นในกล้องมีผู้หญิงแตะคีย์การ์ดขึ้นมาชั้นเก้าเมื่อยี่สิบนาทีก่อน ทุกอย่างเรียบร้อยดีไหมครับ",
    ),
    "tape": (
        REPO_ROOT / "public" / "audio" / "voices" / "apartment-904" / "open-3.wav",
        "ถ้าเธอตื่นแล้ว อย่าดื่มชานะ เมย์ไม่ได้แวะมาหาเธอคืนนี้ เธอแอบอยู่ในห้องนี้ตั้งแต่ก่อนเธอหลับแล้ว",
    ),
}

MOOD_SPEED: dict[str, float] = {
    "whisper": 0.92,
    "eerie": 0.94,
    "calm": 0.98,
    "revelation": 0.96,
    "tense": 1.02,
    "panic": 1.08,
}


class SynthesizeRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=600)
    spokenText: str | None = None
    speaker: Literal["narrator", "mint", "knight", "tape"] = "narrator"
    gender: Literal["male", "female"] = "male"
    mood: Literal["eerie", "tense", "panic", "whisper", "revelation", "calm"] = "tense"
    deliveryNote: str = ""
    storyId: str | None = None


app = FastAPI(title="iVoice Local F5-TTS-Thai Server", version="1.0.0")
_tts_engine = None
_infer_lock = asyncio.Lock()


def _get_device() -> str:
    forced = os.environ.get("IVOICE_TTS_DEVICE", "").strip().lower()
    if forced in ("cuda", "cpu"):
        return forced
    return "cuda" if torch.cuda.is_available() else "cpu"


def _load_tts_engine():
    global _tts_engine
    if _tts_engine is not None:
        return _tts_engine

    from f5_tts_th.tts import TTS  # type: ignore

    model_name = os.environ.get("IVOICE_F5_MODEL", "v1").strip() or "v1"
    device = _get_device()
    print(f"[iVoice Local TTS] Loading f5-tts-th ({model_name}) on {device}...")
    _tts_engine = TTS(model=model_name, device=device)
    print("[iVoice Local TTS] Model ready.")
    return _tts_engine


def _resolve_reference(speaker: str, mood: str) -> tuple[Path, str]:
    # 1. Custom per-speaker + per-mood clip: scripts/local-tts/voices/<speaker>_<mood>.wav
    for stem in (f"{speaker}_{mood}", speaker):
        wav_path = LOCAL_VOICES_DIR / f"{stem}.wav"
        txt_path = LOCAL_VOICES_DIR / f"{stem}.txt"
        if wav_path.exists() and txt_path.exists():
            ref_text = txt_path.read_text(encoding="utf-8").strip()
            if ref_text:
                return wav_path, ref_text

    # 2. Out-of-the-box human Gemini reference WAVs in public/audio/voices/
    default_entry = DEFAULT_REFS.get(speaker) or DEFAULT_REFS["narrator"]
    wav_path, ref_text = default_entry
    if not wav_path.exists():
        raise FileNotFoundError(
            f"Reference audio missing for '{speaker}': {wav_path}. "
            f"Add {LOCAL_VOICES_DIR / (speaker + '.wav')} and .txt."
        )
    return wav_path, ref_text


def _synthesize_sync(req: SynthesizeRequest) -> bytes:
    tts = _load_tts_engine()
    ref_audio, ref_text = _resolve_reference(req.speaker, req.mood)
    speed = MOOD_SPEED.get(req.mood, 1.0)
    steps = int(os.environ.get("IVOICE_F5_STEPS", "28"))

    # Use autocast FP16 on CUDA to keep RTX 3050 6GB VRAM well below limit
    device = _get_device()
    if device == "cuda":
        with torch.inference_mode(), torch.amp.autocast("cuda", dtype=torch.float16):
            wav = tts.infer(
                ref_audio=str(ref_audio),
                ref_text=ref_text,
                gen_text=req.text,
                step=steps,
                speed=speed,
            )
    else:
        with torch.inference_mode():
            wav = tts.infer(
                ref_audio=str(ref_audio),
                ref_text=ref_text,
                gen_text=req.text,
                step=steps,
                speed=speed,
            )

    if isinstance(wav, tuple):
        wav_arr, sample_rate = wav[0], int(wav[1])
    else:
        wav_arr, sample_rate = wav, 24000

    audio_np = np.asarray(wav_arr, dtype=np.float32).squeeze()
    # Peak-normalize gently to -1 dBFS so all 4 characters have balanced loudness
    peak = float(np.max(np.abs(audio_np))) if audio_np.size > 0 else 0.0
    if peak > 1e-6:
        audio_np = audio_np * (0.89 / peak)

    buf = io.BytesIO()
    sf.write(buf, audio_np, sample_rate, format="WAV", subtype="PCM_16")

    if device == "cuda":
        torch.cuda.empty_cache()
    gc.collect()

    return buf.getvalue()


@app.get("/health")
async def health():
    device = _get_device()
    vram_mb = (
        round(torch.cuda.memory_allocated() / (1024 * 1024), 1)
        if device == "cuda"
        else 0.0
    )
    voices_ready = {}
    for speaker in ("narrator", "mint", "knight", "tape"):
        try:
            ref_path, _ = _resolve_reference(speaker, "calm")
            voices_ready[speaker] = ref_path.name
        except FileNotFoundError:
            voices_ready[speaker] = None

    return {
        "ok": True,
        "model": "f5-tts-th",
        "device": device,
        "loaded": _tts_engine is not None,
        "vramMb": vram_mb,
        "voices": voices_ready,
    }


@app.post("/synthesize")
async def synthesize(req: SynthesizeRequest):
    async with _infer_lock:
        try:
            wav_bytes = await asyncio.to_thread(_synthesize_sync, req)
        except FileNotFoundError as exc:
            raise HTTPException(status_code=500, detail=str(exc)) from exc
        except Exception as exc:
            raise HTTPException(status_code=500, detail=f"F5-TTS-Thai error: {exc}") from exc

    return Response(content=wav_bytes, media_type="audio/wav")


if __name__ == "__main__":
    import uvicorn

    port = int(os.environ.get("PORT", "8008"))
    uvicorn.run(app, host="127.0.0.1", port=port, log_level="info")
