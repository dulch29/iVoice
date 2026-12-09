import { mkdir, writeFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

for (const envPath of ['.env.local', 'd:/Projects/iVoice/.env.local']) {
  if (existsSync(envPath)) {
    for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const idx = line.indexOf('=');
      if (idx > 0 && !line.trim().startsWith('#')) {
        const key = line.slice(0, idx).trim();
        const val = line.slice(idx + 1).trim();
        if (!process.env[key]) process.env[key] = val;
      }
    }
  }
}

function pcm16ToWavBuffer(pcmBase64, sampleRate = 24000, channels = 1) {
  const pcm = Buffer.from(pcmBase64, 'base64');
  const header = Buffer.alloc(44);
  const byteRate = sampleRate * channels * 2;
  const blockAlign = channels * 2;
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

function wavDurationSeconds(wavBuf) {
  if (wavBuf.length < 44 || wavBuf.toString('ascii', 0, 4) !== 'RIFF') {
    return null;
  }
  const byteRate = wavBuf.readUInt32LE(28);
  const dataLen = wavBuf.readUInt32LE(40);
  if (!byteRate) return null;
  return dataLen / byteRate;
}

function normalizeThaiScriptText(raw) {
  const ELLIPSIS = '\uE000';
  return raw
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\b91\.5\b/g, 'เก้าสิบเอ็ดจุดห้า')
    .replace(/\b904\b/g, 'เก้าศูนย์สี่')
    .replace(/\b404\b/g, 'สี่ศูนย์สี่')
    .replace(/\.{2,}|…+/g, ELLIPSIS)
    .replace(/([\u0E00-\u0E7F])\./g, '$1 ')
    .replace(new RegExp(ELLIPSIS, 'g'), '...')
    .replace(/[“”"'—–]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const GEMINI_VOICE_MAP = {
  narrator: 'Charon',
  mint: 'Aoede',
  knight: 'Fenrir',
  tape: 'Kore',
};

// Verified ElevenLabs Free premade voices (category === 'premade')
const ELEVENLABS_VOICE_MAP = {
  narrator: 'JBFqnCBsd6RMkjVDRZzb', // George
  mint: 'cgSgspJ2msm6clMCkdW9', // Jessica
  knight: 'onwK4e9ZLuTAKqWW03F9', // Daniel
  tape: 'EXAVITQu4vr4xnSDxMaL', // Sarah
};

const LINES = [
  {
    id: 'clubroom-404/open-0',
    storyId: 'clubroom-404',
    file: 'open-0.wav',
    speaker: 'narrator',
    mood: 'calm',
    deliveryNote: 'พูดช้า นิ่ง เป็นกันเองแบบเล่าจากมุมมองบุคคลที่หนึ่ง',
    text: 'ห้าทุ่มสี่สิบห้า... คุณกับเพื่อนอีกสองคน — มิ้นต์ กับ ไนท์ — แอบขึ้นมาเคลียร์ของเก่าที่ห้องชมรมถ่ายภาพชั้นสี่ก่อนตึกปิด เพราะพรุ่งนี้เขาจะรื้อห้องนี้ทิ้งแล้ว',
  },
  {
    id: 'clubroom-404/open-1',
    storyId: 'clubroom-404',
    file: 'open-1.wav',
    speaker: 'mint',
    mood: 'tense',
    deliveryNote: 'เริ่มพูดปกติแล้วชะงัก เสียงเริ่มสั่น คุยกับผู้เล่นตรงๆ',
    text: 'นี่ เธอช่วยเก็บกล่องตรงโต๊ะนั้นทีนะ จะได้รีบกลับก่อนฝนหนัก... เอ๊ะ เดี๋ยว เมื่อกี้ได้ยินเสียงกลอนประตูดังกริ๊กป่ะ เหมือนมันล็อกเองเลยอ่ะ ลองไปดูหน่อยดิ',
  },
  {
    id: 'clubroom-404/open-2',
    storyId: 'clubroom-404',
    file: 'open-2.wav',
    speaker: 'tape',
    mood: 'whisper',
    deliveryNote: 'กระซิบแผ่วๆ เย็นยะเยือก สั้นๆ จังหวะธรรมชาติ',
    text: 'อย่าเพิ่งกลับ... มีคนในห้องนี้ยังไม่ได้กลับบ้าน...',
  },
  {
    id: 'clubroom-404/open-3',
    storyId: 'clubroom-404',
    file: 'open-3.mp3',
    speaker: 'knight',
    mood: 'tense',
    deliveryNote: 'น้ำเสียงนิ่งเกินไป กดต่ำ หันมาบอกผู้เล่นตรงๆ',
    text: 'เฮ้ย อย่าเพิ่งไปแตะเครื่องอัดเสียงนะ... แกได้ยินใช่ไหม เมื่อกี้มันเสียงพี่พราว',
  },
  {
    id: 'highway-2am/open-0',
    storyId: 'highway-2am',
    file: 'open-0.mp3',
    speaker: 'narrator',
    mood: 'calm',
    deliveryNote: 'พูดช้า นิ่ง เล่าจากมุมมองคนขับรถตอนดึก',
    text: 'ตีสองตรง... คุณกำลังขับรถกลับบ้านบนทางด่วนหลังเลิกงานศพเพื่อนร่วมชั้น โดยมี "ฟ้า" เพื่อนสนิทที่นั่งเงียบมาตลอดทางอยู่เบาะข้างๆ ฝนเพิ่งซา เหลือแค่เสียงยางบดถนน',
  },
  {
    id: 'highway-2am/open-1',
    storyId: 'highway-2am',
    file: 'open-1.wav',
    speaker: 'mint',
    mood: 'tense',
    deliveryNote: 'เริ่มพูดปกติแล้วชะงัก หันมาถามคนขับตรงๆ เสียงเริ่มสั่น จังหวะธรรมชาติ',
    text: 'ขับอีกประมาณสิบห้านาทีก็ลงทางด่วนแล้วเนอะ... เอ๊ะ เมื่อกี้เธอเผลอไปโดนปุ่มวิทยุหรือเปล่า ทำไมมันจูนไปคลื่น 91.5 เองวะ คลื่นนี้มันปิดไปสามปีแล้วนะ',
  },
  {
    id: 'highway-2am/open-2',
    storyId: 'highway-2am',
    file: 'open-2.mp3',
    speaker: 'tape',
    mood: 'whisper',
    deliveryNote: 'นุ่มเหมือนพิธีกรวิทยุดึก แต่เย็นยะเยือก อ่านชัดเจนเป็นธรรมชาติ',
    text: 'สวัสดีค่ะคนที่ยังขับรถอยู่ตอนตีสอง... นี่คือคลื่นดึกบนทางด่วน คืนนี้พี่ขอรับสายผู้ฟังคนสุดท้ายนะคะ',
  },
  {
    id: 'apartment-904/open-0',
    storyId: 'apartment-904',
    file: 'open-0.mp3',
    speaker: 'narrator',
    mood: 'calm',
    deliveryNote: 'พูดจังหวะธรรมชาติ นิ่ง ชัดเจน ไม่ลากเสียง เล่าจากมุมมองบุคคลที่หนึ่งตอนเพิ่งสะดุ้งตื่น',
    text: 'ตีหนึ่งสิบห้า... คุณสะดุ้งตื่นบนโซฟาในคอนโดห้องเก้าร้อยสี่ หลังกินยาแก้แพ้หลับไปตอนห้าทุ่ม ข้างนอกฝนเทลงมาหนัก แต่ในครัวกลับมีเสียงคนชงชา ทั้งที่คุณจำได้ว่าล็อกห้องอยู่คนเดียว',
  },
  {
    id: 'apartment-904/open-1',
    storyId: 'apartment-904',
    file: 'open-1.wav',
    speaker: 'mint',
    mood: 'calm',
    deliveryNote: 'น้ำเสียงอ่อนโยนเป็นห่วงเหมือนเพื่อนสนิท แต่ดูนิ่งเกินไปนิดหนึ่ง',
    text: 'อ้าว ตื่นแล้วเหรอแก... ฉันเอง เมย์ไง ก็ฉันขอมาค้างด้วยตั้งแต่สามทุ่มก่อนฝนจะตก แกกินยาแล้วลืมอีกแล้วป่ะเนี่ย อ่ะ ดื่มชาอุ่นๆ ก่อนดิ จะได้หายมึน',
  },
  {
    id: 'apartment-904/open-2',
    storyId: 'apartment-904',
    file: 'open-2.wav',
    speaker: 'knight',
    mood: 'tense',
    deliveryNote: 'เสียงผ่านอินเตอร์คอม จริงจัง กดต่ำและรีบร้อน',
    text: 'ขอโทษนะครับห้องเก้าร้อยสี่ ผมเอกยามกะดึกข้างล่าง เมื่อยี่สิบนาทีก่อนมีผู้หญิงใส่เสื้อกันฝนสีเทาใช้คีย์การ์ดสำรองห้องคุณแตะขึ้นลิฟต์ไปชั้นเก้า... ตอนนี้ในห้องมีคนอยู่กับคุณหรือเปล่าครับ',
  },
  {
    id: 'apartment-904/open-3',
    storyId: 'apartment-904',
    file: 'open-3.wav',
    speaker: 'mint',
    mood: 'tense',
    deliveryNote: 'เสียงยังเบาและนุ่ม แต่รอยยิ้มแข็งค้าง พูดช้าลงอย่างกดดัน',
    text: 'วางหูเถอะแก... ยามคนนั้นมันเพี้ยน เคยมีคนร้องเรียนว่ามันชอบแอบดูลูกบ้านตอนดึกด้วย อย่าไปเชื่อมันเลยนะ เชื่อฉันสิ',
  },
];

function getEnvKeys(poolVar, singleVar) {
  const pool = process.env[poolVar]?.trim() ?? '';
  const single = process.env[singleVar]?.trim() ?? '';
  return Array.from(
    new Set([...pool.split(/[\s,]+/), single].map((k) => k.trim()).filter(Boolean))
  );
}

async function checkElevenLabsQuota() {
  const keys = getEnvKeys('ELEVENLABS_API_KEYS', 'ELEVENLABS_API_KEY');
  if (keys.length === 0) {
    return { availableKey: null, remaining: 0, details: 'no_keys' };
  }
  for (let i = 0; i < keys.length; i++) {
    try {
      const res = await fetch('https://api.elevenlabs.io/v1/user/subscription', {
        headers: { 'xi-api-key': keys[i] },
      });
      if (!res.ok) continue;
      const sub = await res.json();
      const remaining = (sub.character_limit ?? 0) - (sub.character_count ?? 0);
      console.log(
        `[ElevenLabs Quota] key#${i + 1} tier=${sub.tier} used=${sub.character_count}/${sub.character_limit} remaining=${remaining}`
      );
      if (remaining >= 3000) {
        return { availableKey: keys[i], remaining, details: 'ok' };
      }
    } catch {
      // ignore and check next key
    }
  }
  return { availableKey: null, remaining: 0, details: 'below_3000_threshold' };
}

async function synthesizeElevenLabs(apiKey, line, normalizedText) {
  const voiceId = ELEVENLABS_VOICE_MAP[line.speaker];
  const modelId = process.env.ELEVENLABS_MODEL_ID?.trim() || 'eleven_v3';
  const res = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=mp3_44100_128`,
    {
      method: 'POST',
      headers: {
        'xi-api-key': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        text: normalizedText,
        model_id: modelId,
        language_code: 'th',
        apply_text_normalization: 'on',
        voice_settings: {
          stability: line.mood === 'whisper' ? 0.32 : 0.45,
          similarity_boost: 0.78,
        },
      }),
    }
  );
  if (!res.ok) {
    throw new Error(`ElevenLabs HTTP ${res.status}`);
  }
  return Buffer.from(await res.arrayBuffer());
}

async function synthesizeGemini(geminiKeys, line, normalizedText) {
  const model = process.env.IVOICE_TTS_MODEL || 'gemini-2.5-flash-preview-tts';
  const prompt = `พูดภาษาไทยตามอารมณ์และจังหวะนี้ (ห้ามอ่านคำสั่งออกเสียง อ่านเฉพาะบทพูดด้วยความเร็วธรรมชาติ เว้นจังหวะตามเครื่องหมาย ... สั้นๆ พอดี ไม่ลากเสียง):
[อารมณ์: ${line.mood} | วิธีพากย์: ${line.deliveryNote}]
"${normalizedText}"`;

  for (let attempt = 0; attempt < 3; attempt++) {
    for (const apiKey of geminiKeys) {
      try {
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: { apiVersion: 'v1beta' },
        });
        const res = await ai.models.generateContent({
          model,
          contents: prompt,
          config: {
            abortSignal: AbortSignal.timeout(30_000),
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: {
                  voiceName: GEMINI_VOICE_MAP[line.speaker],
                },
              },
            },
          },
        });
        const parts = res.candidates?.[0]?.content?.parts ?? [];
        const inline = parts.find((p) => p.inlineData?.data)?.inlineData;
        if (inline?.data) {
          const wavBuf = inline.mimeType?.includes('wav')
            ? Buffer.from(inline.data, 'base64')
            : pcm16ToWavBuffer(inline.data, 24000, 1);
          const dur = wavDurationSeconds(wavBuf);
          if (dur !== null && dur > 20) {
            console.warn(
              `[Gemini TTS] Rejected sluggish audio for ${line.id} (${dur.toFixed(2)}s > 20s), retrying...`
            );
            continue;
          }
          return wavBuf;
        }
      } catch (err) {
        console.warn(
          `[Gemini TTS] Retry ${attempt + 1} for ${line.id}:`,
          err?.message ?? err
        );
      }
    }
    await new Promise((r) => setTimeout(r, 2500 * (attempt + 1)));
  }
  throw new Error(`Failed to generate ${line.id} via Gemini TTS`);
}

function splitThaiChunks(text, maxLen = 90) {
  const cleaned = text.replace(/\.{2,}/g, ', ').replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxLen) return [cleaned];
  const parts = cleaned.split(/(?<=,)\s+|\s+/);
  const chunks = [];
  let current = '';
  for (const part of parts) {
    if (!current) {
      current = part;
    } else if ((current + ' ' + part).length <= maxLen) {
      current += ' ' + part;
    } else {
      chunks.push(current.trim());
      current = part;
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks;
}

async function synthesizeEdgeChunk(voice, chunkText, prosody) {
  const tts = new MsEdgeTTS();
  await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
  const { audioStream } = tts.toStream(chunkText, prosody);
  const chunks = [];
  try {
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        audioStream.destroy();
        reject(new Error('edge_tts_timeout'));
      }, 15_000);
      audioStream.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
      audioStream.on('end', () => {
        clearTimeout(timeout);
        resolve();
      });
      audioStream.on('error', (err) => {
        clearTimeout(timeout);
        reject(err);
      });
    });
  } finally {
    try {
      tts.close();
    } catch {
      // ignore
    }
  }
  const buf = Buffer.concat(chunks);
  if (buf.length === 0) throw new Error('edge_empty_audio');
  return buf;
}

async function synthesizeLocal(line, normalizedText) {
  const baseUrl = process.env.IVOICE_LOCAL_TTS_URL?.trim().replace(/\/+$/, '');
  if (!baseUrl) {
    throw new Error('IVOICE_LOCAL_TTS_URL is not set');
  }
  const isFemale = line.speaker === 'mint' || line.speaker === 'tape';
  const res = await fetch(`${baseUrl}/synthesize`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(45_000),
    body: JSON.stringify({
      text: normalizedText,
      speaker: line.speaker,
      gender: isFemale ? 'female' : 'male',
      mood: line.mood,
      deliveryNote: line.deliveryNote,
      storyId: line.storyId,
    }),
  });
  if (!res.ok) {
    throw new Error(`Local TTS HTTP ${res.status}: ${(await res.text().catch(() => '')).slice(0, 160)}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length === 0) throw new Error('local_empty_audio');
  return buf;
}

async function synthesizeEdgeNeural(line, normalizedText) {
  const isFemale = line.speaker === 'mint' || line.speaker === 'tape';
  const voice = isFemale ? 'th-TH-PremwadeeNeural' : 'th-TH-NiwatNeural';
  const prosody = isFemale
    ? line.mood === 'whisper'
      ? { rate: '-5%' }
      : { rate: '-3%' }
    : { rate: '-8%', pitch: '-4Hz' };

  const textChunks = splitThaiChunks(normalizedText, isFemale ? 45 : 140);
  const audioBuffers = [];
  for (const chunkText of textChunks) {
    let chunkBuf = null;
    let lastErr;
    for (let attempt = 0; attempt < 8; attempt++) {
      try {
        chunkBuf = await synthesizeEdgeChunk(voice, chunkText, prosody);
        break;
      } catch (err) {
        lastErr = err;
        await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
      }
    }
    if (!chunkBuf) throw lastErr ?? new Error('edge_chunk_failed');
    audioBuffers.push(chunkBuf);
  }
  return Buffer.concat(audioBuffers);
}

function parseArgs(argv) {
  let force = false;
  let checkQuotaOnly = false;
  let provider = 'auto';
  const onlyFilters = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--force') {
      force = true;
    } else if (arg === '--check-quota') {
      checkQuotaOnly = true;
    } else if (arg === '--only' && argv[i + 1]) {
      onlyFilters.push(
        ...argv[++i]
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      );
    } else if (arg === '--provider' && argv[i + 1]) {
      provider = argv[++i].trim().toLowerCase();
    } else if (!arg.startsWith('--')) {
      onlyFilters.push(arg.trim());
    }
  }

  return { force, checkQuotaOnly, provider, onlyFilters };
}

function matchesFilter(line, filters) {
  if (filters.length === 0) return true;
  return filters.some(
    (f) =>
      f === line.storyId ||
      f === line.id ||
      f === `${line.storyId}/${line.file}`
  );
}

async function main() {
  const { force, checkQuotaOnly, provider, onlyFilters } = parseArgs(
    process.argv.slice(2)
  );

  const quota = await checkElevenLabsQuota();
  if (checkQuotaOnly) {
    console.log('Quota check complete:', JSON.stringify({ remaining: quota.remaining, details: quota.details }));
    return;
  }

  const geminiKeys = getEnvKeys('GEMINI_API_KEYS', 'GEMINI_API_KEY');
  const useLocal = provider === 'local';
  const useElevenLabs =
    !useLocal &&
    (provider === 'elevenlabs' || provider === 'auto') &&
    Boolean(quota.availableKey);

  if (useLocal && !process.env.IVOICE_LOCAL_TTS_URL?.trim()) {
    console.error('IVOICE_LOCAL_TTS_URL is required when using --provider local (e.g. http://127.0.0.1:8008).');
    process.exit(1);
  }

  if (!useLocal && provider !== 'edge' && !useElevenLabs && geminiKeys.length === 0) {
    console.error('No usable ElevenLabs quota (>=3000 chars) and no GEMINI_API_KEY configured.');
    process.exit(1);
  }

  console.log(
    `[Opening Voices] provider=${useLocal ? 'local' : provider === 'edge' ? 'edge' : useElevenLabs ? 'elevenlabs' : 'gemini'} force=${force} filters=${onlyFilters.join(',') || 'all'}`
  );

  for (const line of LINES) {
    if (!matchesFilter(line, onlyFilters)) continue;
    const dir = path.join('public', 'audio', 'voices', line.storyId);
    await mkdir(dir, { recursive: true });
    const outPath = path.join(dir, line.file);

    if (!force && existsSync(outPath)) {
      console.log(`SKIP (exists) ${outPath}`);
      continue;
    }

    const normalizedText = normalizeThaiScriptText(line.text);
    let buf;
    let usedProvider = useElevenLabs ? 'elevenlabs' : `gemini:${GEMINI_VOICE_MAP[line.speaker]}`;
    if (useLocal) {
      buf = await synthesizeLocal(line, normalizedText);
      usedProvider = 'local:f5-tts-th';
    } else if (provider === 'edge') {
      buf = await synthesizeEdgeNeural(line, normalizedText);
      usedProvider = 'edge';
    } else if (useElevenLabs) {
      buf = await synthesizeElevenLabs(quota.availableKey, line, normalizedText);
    } else {
      try {
        buf = await synthesizeGemini(geminiKeys, line, normalizedText);
      } catch (err) {
        console.warn(`[Opening Voices] Gemini unavailable (${err.message}); falling back to Edge Neural TTS for ${line.id}`);
        buf = await synthesizeEdgeNeural(line, normalizedText);
        usedProvider = 'edge';
      }
    }

    const isWav = buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF';
    const expectedExt = isWav ? '.wav' : '.mp3';
    const actualOutPath = outPath.replace(/\.(wav|mp3)$/i, expectedExt);
    await writeFile(actualOutPath, buf);
    const dur = wavDurationSeconds(buf);
    const estMp3Dur = dur === null ? buf.length / 6000 : dur; // 48kbps = 6000 bytes/sec
    console.log(
      `OK [${usedProvider}] ${actualOutPath} (${buf.length} bytes, ~${estMp3Dur.toFixed(2)}s)`
    );
    await new Promise((r) => setTimeout(r, 2000));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
