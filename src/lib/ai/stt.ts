import { GoogleGenAI } from '@google/genai';
import {
  getAvailableElevenLabsKeys,
  markElevenLabsKeyCooldown,
} from '@/lib/ai/elevenlabs-keys';
import { getGeminiKeyCount, runWithGeminiKeyFailover } from '@/lib/ai/gemini-keys';
import {
  normalizeVoiceActionText,
  type SttContextHints,
} from '@/lib/story/action-normalizer';

export type SttProviderType = 'gemini' | 'openai' | 'elevenlabs';

export interface SttRequest {
  audioBase64: string;
  mimeType: string;
  language?: string;
  contextHints?: SttContextHints;
}

export interface SttResult {
  transcript: string;
  provider: SttProviderType;
}

const DEFAULT_GEMINI_STT_MODEL = 'gemini-2.5-flash';
const DEFAULT_OPENAI_STT_MODEL = 'gpt-4o-mini-transcribe';
const DEFAULT_ELEVENLABS_STT_MODEL = 'scribe_v2';
const STT_TIMEOUT_MS = 20_000;

function collectKeyterms(hints?: SttContextHints): string[] {
  if (!hints) return [];
  const candidates = [
    hints.storyTitle ?? '',
    hints.location ?? '',
    ...(hints.castNames ?? []),
    ...(hints.items ?? []),
    ...(hints.choices ?? []),
  ];
  return Array.from(
    new Set(
      candidates
        .map((s) => s.trim())
        .filter((s) => s.length >= 2 && s.length <= 48)
    )
  ).slice(0, 30);
}

const ALLOWED_BASE_MIME_TYPES = new Set([
  'audio/webm',
  'audio/mp4',
  'audio/ogg',
  'audio/wav',
  'audio/wave',
  'audio/x-wav',
  'audio/mpeg',
  'audio/mp3',
  'audio/x-m4a',
  'audio/m4a',
  'audio/aac',
]);

const MIME_TO_EXT: Record<string, string> = {
  'audio/webm': 'webm',
  'audio/mp4': 'mp4',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
  'audio/wave': 'wav',
  'audio/x-wav': 'wav',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/x-m4a': 'm4a',
  'audio/m4a': 'm4a',
  'audio/aac': 'aac',
};

export function normalizeAudioMimeType(raw: string): string | null {
  const base = raw.split(';')[0]?.trim().toLowerCase() ?? '';
  if (!ALLOWED_BASE_MIME_TYPES.has(base)) {
    return null;
  }
  if (base === 'audio/wave' || base === 'audio/x-wav') return 'audio/wav';
  if (base === 'audio/mp3') return 'audio/mpeg';
  if (base === 'audio/x-m4a' || base === 'audio/m4a') return 'audio/mp4';
  return base;
}

export function cleanTranscriptOutput(raw: string): string {
  const trimmed = raw
    .replace(/^```[\s\S]*?\n|```$/g, '')
    .replace(/^(ข้อความ|คำพูด|transcript|transcription)\s*[:：]\s*/i, '')
    .trim();

  if (
    !trimmed ||
    /^(ไม่มีเสียงพูด|เงียบ|no speech|silence|inaudible|\[silence\]|\[no speech\]|\(เงียบ\))$/i.test(
      trimmed
    )
  ) {
    return '';
  }

  return normalizeVoiceActionText(trimmed);
}

async function callGeminiStt(
  audioBase64: string,
  mimeType: string,
  language: string,
  contextHints?: SttContextHints
): Promise<SttResult | null> {
  if (getGeminiKeyCount() === 0) return null;

  const model =
    process.env.IVOICE_STT_MODEL?.trim() || DEFAULT_GEMINI_STT_MODEL;
  const langLabel = language.toLowerCase().startsWith('th')
    ? 'ภาษาไทย (อาจมีคำอังกฤษปนได้)'
    : language;
  const terms = collectKeyterms(contextHints);
  const biasLine =
    terms.length > 0
      ? `\nคำศัพท์/ชื่อเฉพาะที่อาจปรากฏในฉากนี้ (ใช้ช่วยสะกดให้ตรงเท่านั้น ห้ามแต่งเติมคำที่ผู้เล่นไม่ได้พูด): ${terms.join(', ')}`
      : '';

  try {
    const rawText = await runWithGeminiKeyFailover(async (apiKey) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), STT_TIMEOUT_MS);
      try {
        const ai = new GoogleGenAI({ apiKey });
        const response = await ai.models.generateContent({
          model,
          contents: [
            {
              inlineData: {
                mimeType,
                data: audioBase64,
              },
            },
            {
              text: `ถอดเสียงพูดของผู้เล่นเกมในไฟล์เสียงนี้เป็นข้อความตรงตัว (${langLabel}) ส่งกลับเฉพาะคำพูดที่ได้ยิน ห้ามเติมคำอธิบาย เครื่องหมายคำพูด หรือวงเล็บ ถ้ามีแต่เสียงรบกวนหรือไม่มีเสียงพูดให้ตอบว่างเปล่า${biasLine}`,
            },
          ],
          config: {
            abortSignal: controller.signal,
            temperature: 0,
            maxOutputTokens: 256,
          },
        });
        return response.text ?? '';
      } finally {
        clearTimeout(timer);
      }
    });

    return {
      transcript: cleanTranscriptOutput(rawText),
      provider: 'gemini',
    };
  } catch (error) {
    console.warn('[STT Gemini] Failed:', error);
    return null;
  }
}

async function callOpenAiStt(
  audioBuffer: Buffer,
  mimeType: string,
  language: string,
  contextHints?: SttContextHints
): Promise<SttResult | null> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) return null;

  const model =
    process.env.OPENAI_STT_MODEL?.trim() || DEFAULT_OPENAI_STT_MODEL;
  const ext = MIME_TO_EXT[mimeType] ?? 'webm';
  const langCode = language.split('-')[0]?.toLowerCase() || 'th';
  const terms = collectKeyterms(contextHints);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), STT_TIMEOUT_MS);
  try {
    const formData = new FormData();
    const blob = new Blob([new Uint8Array(audioBuffer)], { type: mimeType });
    formData.append('file', blob, `voice.${ext}`);
    formData.append('model', model);
    formData.append('language', langCode);
    if (terms.length > 0) {
      formData.append('prompt', terms.join(', '));
    }

    const response = await fetch(
      'https://api.openai.com/v1/audio/transcriptions',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
        },
        body: formData,
        signal: controller.signal,
      }
    );

    if (!response.ok) {
      console.warn(`[STT OpenAI] HTTP ${response.status}`);
      return null;
    }

    const data = (await response.json()) as { text?: string };
    return {
      transcript: cleanTranscriptOutput(data.text ?? ''),
      provider: 'openai',
    };
  } catch (error) {
    console.warn('[STT OpenAI] Failed:', error);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function callElevenLabsStt(
  audioBuffer: Buffer,
  mimeType: string,
  language: string,
  contextHints?: SttContextHints
): Promise<SttResult | null> {
  const keys = getAvailableElevenLabsKeys();
  if (keys.length === 0) return null;

  const model =
    process.env.ELEVENLABS_STT_MODEL?.trim() || DEFAULT_ELEVENLABS_STT_MODEL;
  const ext = MIME_TO_EXT[mimeType] ?? 'webm';
  const langCode = language.toLowerCase().startsWith('th') ? 'tha' : undefined;
  const terms = collectKeyterms(contextHints);

  for (const apiKey of keys) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), STT_TIMEOUT_MS);
    try {
      const formData = new FormData();
      const blob = new Blob([new Uint8Array(audioBuffer)], { type: mimeType });
      formData.append('file', blob, `voice.${ext}`);
      formData.append('model_id', model);
      if (langCode) {
        formData.append('language_code', langCode);
      }
      if (terms.length > 0) {
        formData.append('keyterms', JSON.stringify(terms));
      }

      const response = await fetch('https://api.elevenlabs.io/v1/speech-to-text', {
        method: 'POST',
        headers: {
          'xi-api-key': apiKey,
        },
        body: formData,
        signal: controller.signal,
      });

      if (response.status === 429) {
        markElevenLabsKeyCooldown(apiKey, 'rate_limit');
        continue;
      }
      if (response.status === 401 || response.status === 402 || response.status === 403) {
        markElevenLabsKeyCooldown(apiKey, 'quota');
        continue;
      }
      if (!response.ok) {
        console.warn(`[STT ElevenLabs] HTTP ${response.status}`);
        continue;
      }

      const data = (await response.json()) as { text?: string };
      return {
        transcript: cleanTranscriptOutput(data.text ?? ''),
        provider: 'elevenlabs',
      };
    } catch (error) {
      console.warn('[STT ElevenLabs] Failed:', error);
    } finally {
      clearTimeout(timer);
    }
  }

  return null;
}

export async function transcribeSpeech(
  request: SttRequest
): Promise<SttResult | null> {
  const normalizedMime = normalizeAudioMimeType(request.mimeType);
  if (!normalizedMime) return null;

  const cleanBase64 = request.audioBase64.replace(/^data:[^;]+;base64,/i, '').trim();
  if (!cleanBase64) return null;

  const audioBuffer = Buffer.from(cleanBase64, 'base64');
  if (audioBuffer.length < 100) {
    return { transcript: '', provider: 'gemini' };
  }

  const language = request.language?.trim() || 'th-TH';

  const geminiResult = await callGeminiStt(
    cleanBase64,
    normalizedMime,
    language,
    request.contextHints
  );
  if (geminiResult) return geminiResult;

  const openAiResult = await callOpenAiStt(
    audioBuffer,
    normalizedMime,
    language,
    request.contextHints
  );
  if (openAiResult) return openAiResult;

  const elevenResult = await callElevenLabsStt(
    audioBuffer,
    normalizedMime,
    language,
    request.contextHints
  );
  if (elevenResult) return elevenResult;

  return null;
}
