import { mkdir, writeFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';

if (existsSync('.env.local')) {
  for (const line of readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
    const idx = line.indexOf('=');
    if (idx > 0 && !line.trim().startsWith('#')) {
      const key = line.slice(0, idx).trim();
      const val = line.slice(idx + 1).trim();
      if (!process.env[key]) process.env[key] = val;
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

const VOICE_MAP = {
  narrator: 'Charon',
  mint: 'Aoede',
  knight: 'Fenrir',
  tape: 'Kore',
};

const LINES = [
  {
    storyId: 'clubroom-404',
    file: 'open-0.wav',
    speaker: 'narrator',
    mood: 'calm',
    deliveryNote: 'พูดช้า นิ่ง เป็นกันเองแบบเล่าจากมุมมองบุคคลที่หนึ่ง',
    text: 'ห้าทุ่มสี่สิบห้า... คุณกับเพื่อนอีกสองคน — มิ้นต์ กับ ไนท์ — แอบขึ้นมาเคลียร์ของเก่าที่ห้องชมรมถ่ายภาพชั้นสี่ก่อนตึกปิด เพราะพรุ่งนี้เขาจะรื้อห้องนี้ทิ้งแล้ว',
  },
  {
    storyId: 'clubroom-404',
    file: 'open-1.wav',
    speaker: 'mint',
    mood: 'tense',
    deliveryNote: 'เริ่มพูดปกติแล้วชะงัก เสียงเริ่มสั่น คุยกับผู้เล่นตรงๆ',
    text: 'นี่ เธอช่วยเก็บกล่องตรงโต๊ะนั้นทีนะ จะได้รีบกลับก่อนฝนหนัก... เอ๊ะ เดี๋ยว เมื่อกี้ได้ยินเสียงกลอนประตูดังกริ๊กป่ะ เหมือนมันล็อกเองเลยอ่ะ ลองไปดูหน่อยดิ',
  },
  {
    storyId: 'clubroom-404',
    file: 'open-2.wav',
    speaker: 'tape',
    mood: 'whisper',
    deliveryNote: 'กระซิบแผ่วๆ เย็นยะเยือก สั้นๆ',
    text: 'อย่าเพิ่งกลับ... มีคนในห้องนี้ยังไม่ได้กลับบ้าน...',
  },
  {
    storyId: 'clubroom-404',
    file: 'open-3.wav',
    speaker: 'knight',
    mood: 'tense',
    deliveryNote: 'น้ำเสียงนิ่งเกินไป กดต่ำ หันมาบอกผู้เล่นตรงๆ',
    text: 'เฮ้ย อย่าเพิ่งไปแตะเครื่องอัดเสียงนะ... แกได้ยินใช่ไหม เมื่อกี้มันเสียงพี่พราว',
  },
  {
    storyId: 'highway-2am',
    file: 'open-0.wav',
    speaker: 'narrator',
    mood: 'calm',
    deliveryNote: 'พูดช้า นิ่ง เล่าจากมุมมองคนขับรถตอนดึก',
    text: 'ตีสองตรง... คุณกำลังขับรถกลับบ้านบนทางด่วนหลังเลิกงานศพเพื่อนร่วมชั้น โดยมี "ฟ้า" เพื่อนสนิทที่นั่งเงียบมาตลอดทางอยู่เบาะข้างๆ ฝนเพิ่งซา เหลือแค่เสียงยางบดถนน',
  },
  {
    storyId: 'highway-2am',
    file: 'open-1.wav',
    speaker: 'mint',
    mood: 'tense',
    deliveryNote: 'เริ่มพูดปกติแล้วชะงัก หันมาถามคนขับตรงๆ เสียงเริ่มสั่น',
    text: 'ขับอีกประมาณสิบห้านาทีก็ลงทางด่วนแล้วเนอะ... เอ๊ะ เมื่อกี้เธอเผลอไปโดนปุ่มวิทยุหรือเปล่า ทำไมมันจูนไปคลื่น 91.5 เองวะ คลื่นนี้มันปิดไปสามปีแล้วนะ',
  },
  {
    storyId: 'highway-2am',
    file: 'open-2.wav',
    speaker: 'tape',
    mood: 'whisper',
    deliveryNote: 'นุ่มเหมือนพิธีกรวิทยุดึก แต่เย็นยะเยือก',
    text: 'สวัสดีค่ะคนที่ยังขับรถอยู่ตอนตีสอง... นี่คือคลื่นดึกบนทางด่วน คืนนี้พี่ขอรับสายผู้ฟังคนสุดท้ายนะคะ',
  },
  {
    storyId: 'apartment-904',
    file: 'open-0.wav',
    speaker: 'narrator',
    mood: 'calm',
    deliveryNote: 'พูดช้า นิ่ง เล่าจากมุมมองบุคคลที่หนึ่งตอนเพิ่งสะดุ้งตื่น',
    text: 'ตีหนึ่งสิบห้า... คุณสะดุ้งตื่นบนโซฟาในคอนโดห้องเก้าร้อยสี่ หลังกินยาแก้แพ้หลับไปตอนห้าทุ่ม ข้างนอกฝนเทลงมาหนัก แต่ในครัวกลับมีเสียงคนชงชา ทั้งที่คุณจำได้ว่าล็อกห้องอยู่คนเดียว',
  },
  {
    storyId: 'apartment-904',
    file: 'open-1.wav',
    speaker: 'mint',
    mood: 'calm',
    deliveryNote: 'น้ำเสียงอ่อนโยนเป็นห่วงเหมือนเพื่อนสนิท แต่ดูนิ่งเกินไปนิดหนึ่ง',
    text: 'อ้าว ตื่นแล้วเหรอแก... ฉันเอง เมย์ไง ก็ฉันขอมาค้างด้วยตั้งแต่สามทุ่มก่อนฝนจะตก แกกินยาแล้วลืมอีกแล้วป่ะเนี่ย อ่ะ ดื่มชาอุ่นๆ ก่อนดิ จะได้หายมึน',
  },
  {
    storyId: 'apartment-904',
    file: 'open-2.wav',
    speaker: 'knight',
    mood: 'tense',
    deliveryNote: 'เสียงผ่านอินเตอร์คอม จริงจัง กดต่ำและรีบร้อน',
    text: 'ขอโทษนะครับห้องเก้าร้อยสี่ ผมเอกยามกะดึกข้างล่าง เมื่อยี่สิบนาทีก่อนมีผู้หญิงใส่เสื้อกันฝนสีเทาใช้คีย์การ์ดสำรองห้องคุณแตะขึ้นลิฟต์ไปชั้นเก้า... ตอนนี้ในห้องมีคนอยู่กับคุณหรือเปล่าครับ',
  },
  {
    storyId: 'apartment-904',
    file: 'open-3.wav',
    speaker: 'mint',
    mood: 'tense',
    deliveryNote: 'เสียงยังเบาและนุ่ม แต่รอยยิ้มแข็งค้าง พูดช้าลงอย่างกดดัน',
    text: 'วางหูเถอะแก... ยามคนนั้นมันเพี้ยน เคยมีคนร้องเรียนว่ามันชอบแอบดูลูกบ้านตอนดึกด้วย อย่าไปเชื่อมันเลยนะ เชื่อฉันสิ',
  },
];

const apiKey = process.env.GEMINI_API_KEY?.trim();
if (!apiKey) {
  console.error('Missing GEMINI_API_KEY in .env.local');
  process.exit(1);
}

const ai = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: 'v1beta' } });
const model = process.env.IVOICE_TTS_MODEL || 'gemini-2.5-flash-preview-tts';

const storyFilter = process.argv[2]?.trim();

for (const line of LINES) {
  if (storyFilter && line.storyId !== storyFilter) continue;
  const dir = path.join('public', 'audio', 'voices', line.storyId);
  await mkdir(dir, { recursive: true });
  const outPath = path.join(dir, line.file);
  const mp3Sibling = outPath.replace(/\.wav$/, '.mp3');
  if (existsSync(outPath) || existsSync(mp3Sibling)) {
    console.log(`SKIP (exists) ${outPath}`);
    continue;
  }

  const prompt = `พูดภาษาไทยตามอารมณ์และจังหวะนี้ (ห้ามอ่านคำสั่งออกเสียง อ่านเฉพาะบทพูด และเว้นจังหวะตามเครื่องหมาย ... ให้ชัด):
[อารมณ์: ${line.mood} | วิธีพากย์: ${line.deliveryNote}]
"${line.text}"`;

  let wavBuf = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: VOICE_MAP[line.speaker] },
            },
          },
        },
      });
      const parts = res.candidates?.[0]?.content?.parts ?? [];
      const inline = parts.find((p) => p.inlineData?.data)?.inlineData;
      if (inline?.data) {
        wavBuf = inline.mimeType?.includes('wav')
          ? Buffer.from(inline.data, 'base64')
          : pcm16ToWavBuffer(inline.data, 24000, 1);
        break;
      }
    } catch (err) {
      console.warn(`Retry ${attempt + 1} for ${outPath}:`, err.message);
      await new Promise((r) => setTimeout(r, 3000 * (attempt + 1)));
    }
  }

  if (!wavBuf) {
    throw new Error(`Failed to generate ${outPath}`);
  }

  await writeFile(outPath, wavBuf);
  console.log(`OK [gemini:${VOICE_MAP[line.speaker]}] ${outPath} (${wavBuf.length} bytes)`);
  // Gentle pacing to respect Gemini TTS free-tier RPM
  await new Promise((r) => setTimeout(r, 2500));
}
