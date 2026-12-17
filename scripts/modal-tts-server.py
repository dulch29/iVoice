"""
iVoice 24/7 Serverless Thai TTS on Modal.com (hotdogs/omnivoice-thai FP16)

- Scale-to-zero ($0 when idle, $30/month free credit on Modal Starter Plan)
- Persistent HuggingFace model cache in a Modal Volume for fast cold starts (~12-20s)
- ~2.2s/sentence on T4 (~$0.59/hr -> ~50 GPU hrs/mo free) or ~1.2s on L4
- OpenAI/VoiceStudio-compatible POST /v1/audio/speech + GET /health

Quick Deploy:
  1. pip install modal
  2. modal setup
  3. modal deploy scripts/modal-tts-server.py

Then copy the printed URL into Vercel Environment Variables:
  VOICESTUDIO_BASE_URL=https://<your-workspace>--ivoice-omnivoice-tts-serve.modal.run
  VOICESTUDIO_MODEL=omnivoice
  VOICESTUDIO_PRIORITY=fallback   # ElevenLabs #1 -> Modal #2 (only wakes on quota/429)
"""

import io
import os
import threading
import time
from typing import Optional

import modal

APP_NAME = "ivoice-omnivoice-tts"
MODEL_ID = "hotdogs/omnivoice-thai"
SAMPLE_RATE = 24000
HF_CACHE_DIR = "/root/.cache/huggingface"

# Change to "L4" for faster synthesis (~1.2s/sentence, ~37 GPU hrs per $30 credit)
GPU_TYPE = "T4"

hf_cache_volume = modal.Volume.from_name("ivoice-hf-cache", create_if_missing=True)

image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("ffmpeg", "libsndfile1")
    .pip_install(
        "torch",
        "omnivoice",
        "fastapi",
        "soundfile",
        "numpy",
        "pydantic",
        "huggingface_hub",
    )
    .env({"HF_HOME": HF_CACHE_DIR})
)

app = modal.App(APP_NAME, image=image)


def resolve_instruct(speaker: str, gender: str, mood: str) -> str:
    """Uses ONLY verified valid OmniVoice English instruct items."""
    g = "male" if gender == "male" else "female"
    if mood == "whisper":
        return f"{g}, whisper"
    if speaker == "narrator":
        if mood in ("panic", "tense"):
            return "female, very high pitch, teenager"
        if mood == "eerie":
            return "female, low pitch, young adult"
        return "female, high pitch, teenager"
    if speaker == "tape":
        return (
            f"{g}, whisper"
            if mood in ("eerie", "whisper")
            else f"{g}, low pitch, young adult"
        )
    if speaker == "knight":
        return (
            f"{g}, low pitch, middle-aged"
            if mood in ("eerie", "tense")
            else f"{g}, moderate pitch, young adult"
        )
    return (
        f"{g}, high pitch, young adult"
        if mood == "panic"
        else f"{g}, moderate pitch, young adult"
    )


@app.cls(
    gpu=GPU_TYPE,
    volumes={HF_CACHE_DIR: hf_cache_volume},
    min_containers=0,
    scaledown_window=300,  # Keep warm 5 min after a request, then scale to $0
    timeout=120,
)
@modal.concurrent(max_inputs=4)
class OmniVoiceServer:
    @modal.enter()
    def load_model(self) -> None:
        import torch
        from omnivoice import OmniVoice

        t0 = time.time()
        self.gen_lock = threading.Lock()
        self.ov = OmniVoice.from_pretrained(
            MODEL_ID,
            device_map="cuda:0",
            dtype=torch.float16,
            load_asr=False,
        )
        # Commit downloaded weights to Volume so future cold starts skip HF download
        hf_cache_volume.commit()
        # 1-sentence GPU warmup
        _ = self.ov.generate(
            text="สวัสดีครับ ระบบเสียงพร้อมใช้งานแล้ว",
            instruct="female, high pitch, teenager",
        )
        print(
            f"[iVoice Modal TTS] {MODEL_ID} FP16 ready on {GPU_TYPE} in {time.time() - t0:.2f}s"
        )

    @modal.asgi_app()
    def serve(self):
        import numpy as np
        import soundfile as sf
        from fastapi import FastAPI, Header, HTTPException, Request
        from fastapi.responses import Response
        from pydantic import BaseModel, ValidationError

        web_app = FastAPI(title="iVoice Modal OmniVoice Thai TTS")
        expected_key = os.environ.get("VOICESTUDIO_API_KEY", "").strip()

        class SpeechRequest(BaseModel):
            model: str = "omnivoice"
            voice: str = "default"
            speaker: str = "narrator"
            gender: str = "female"
            mood: str = "calm"
            input: str
            language: str = "th"
            response_format: str = "wav"
            speed: float = 1.0
            instructions: Optional[str] = None

        @web_app.get("/health")
        def health():
            return {
                "ok": True,
                "model": MODEL_ID,
                "gpu": GPU_TYPE,
                "sample_rate": SAMPLE_RATE,
            }

        @web_app.post("/v1/audio/speech")
        async def create_speech(
            request: Request,
            authorization: Optional[str] = Header(default=None),
        ):
            if expected_key:
                token = (authorization or "").removeprefix("Bearer ").strip()
                if token != expected_key:
                    raise HTTPException(status_code=401, detail="Invalid API key")

            try:
                payload = await request.json()
                req = SpeechRequest.model_validate(payload)
            except (ValueError, ValidationError) as exc:
                raise HTTPException(status_code=422, detail=str(exc)) from exc

            raw_text = req.input.strip()
            if not raw_text:
                raise HTTPException(status_code=400, detail="Empty input")

            instruct = resolve_instruct(req.speaker, req.gender, req.mood)
            with self.gen_lock:
                audio = self.ov.generate(text=raw_text, instruct=instruct)

            wav = np.asarray(audio[0], dtype=np.float32)
            buf = io.BytesIO()
            sf.write(buf, wav, SAMPLE_RATE, format="WAV", subtype="PCM_16")
            return Response(content=buf.getvalue(), media_type="audio/wav")

        return web_app
