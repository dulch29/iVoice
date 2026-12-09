# Local Thai Expressive TTS Server (`F5-TTS-Thai` / ThonburianTTS)

รันเสียงพากย์ภาษาไทยแบบคนจริง **ฟรี 100% ไม่จำกัดโควต้า** บนการ์ดจอ **NVIDIA RTX 3050 6GB** (ใช้ VRAM ~4.0–4.5 GB ด้วย FP16 + inference lock กัน OOM)

## 1. ติดตั้งครั้งเดียว (Windows PowerShell)

```powershell
cd d:\Projects\iVoice
python -m venv scripts\local-tts\.venv
.\scripts\local-tts\.venv\Scripts\Activate.ps1

# 1) ติดตั้ง PyTorch รุ่น CUDA (สำคัญมากเพื่อให้รันบน RTX 3050)
pip install torch torchaudio --index-url https://download.pytorch.org/whl/cu124

# 2) ติดตั้ง F5-TTS-Thai + FastAPI
pip install -r scripts\local-tts\requirements.txt
```

> **Tip สำหรับเครื่อง RAM 16GB:** ปิดแท็บ Chrome/โปรแกรมหนักๆ ที่ไม่ใช้ก่อนรัน เพื่อไม่ให้ Windows swap ลง SSD

## 2. เปิด Local TTS Server

```powershell
.\scripts\local-tts\.venv\Scripts\Activate.ps1
python scripts\local-tts\server.py
```

เช็คว่าพร้อมใช้งาน: เปิด `http://127.0.0.1:8008/health` (ควรเห็น `"device": "cuda"` และ `"ok": true`)

## 3. เชื่อมเข้า Project iVoice

เพิ่ม 1 บรรทัดใน `.env.local`:

```env
IVOICE_LOCAL_TTS_URL=http://127.0.0.1:8008
```

จากนั้นรัน `npm run dev` — ระบบจะส่งเสียงไป **Local F5-TTS-Thai เป็นอันดับ 1 อัตโนมัติ** (0 เครดิต ElevenLabs/Gemini) และถ้าคุณปิดเซิร์ฟเวอร์ local จะ fallback กลับไป Cloud อัตโนมัติภายใน 30 วินาที

## 4. ปรับแต่งเสียงพากย์ & อารมณ์ (Zero-Shot Voice Cloning)

ค่าเริ่มต้นใช้ไฟล์เสียงคนจริงที่มีอยู่แล้วใน `public/audio/voices/` ครบทั้ง 4 บท (`narrator`, `mint`, `knight`, `tape`) **ใช้งานได้ทันทีไม่ต้องอัดเพิ่ม**

ถ้าอยากโคลนเสียงคนไทยจริงหรือแยกอารมณ์ให้ชัดขึ้น (เช่น เสียงกระซิบ / เสียงกรีดร้องตกใจ) แค่วางไฟล์ `.wav` (5–10 วินาที, ชัด ไม่มีเสียงรบกวน) + `.txt` (ข้อความที่พูดในคลิป) ไว้ใน `scripts/local-tts/voices/`:

- `scripts/local-tts/voices/narrator.wav` + `narrator.txt`
- `scripts/local-tts/voices/mint.wav` + `mint.txt`
- `scripts/local-tts/voices/mint_whisper.wav` + `mint_whisper.txt` *(อารมณ์เฉพาะ)*
- `scripts/local-tts/voices/mint_panic.wav` + `mint_panic.txt`
- `scripts/local-tts/voices/knight.wav` + `knight.txt`
- `scripts/local-tts/voices/tape_whisper.wav` + `tape_whisper.txt`

## 5. รีเจนไฟล์เสียงเปิดตอนทั้งหมดฟรี

เมื่อเปิด `server.py` แล้ว สามารถสั่งรีเจนไฟล์เสียงเปิดตอน (แทน Edge TTS) ได้ฟรีด้วย:

```powershell
node scripts/generate-opening-voices.mjs --provider local --only apartment-904/open-0,highway-2am/open-2 --force
```
