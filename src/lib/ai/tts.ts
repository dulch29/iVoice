import { createHash } from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { CLUBROOM_404_BLUEPRINT } from '@/stories/clubroom-404';
import type { MoodType, SpeakerId, VoiceProviderType } from '@/stories/types';
import { pcm16ToWavBase64 } from './wav';

const MAX_TTS_CACHE_ENTRIES = 60;
const ttsCache = new Map<string, TtsResult>();

function getTtsCacheKey(req: TtsRequest): string {
  const providerTag = process.env.ELEVENLABS_API_KEY?.trim()
    ? `eleven:${process.env.ELEVENLABS_MODEL_ID?.trim() || 'eleven_v3'}`
    : 'gemini';
  const raw = `${providerTag}|${req.speaker}|${req.mood}|${(req.spokenText || req.text).trim()}`;
  return createHash('sha256').update(raw).digest('hex');
}

function setTtsCache(key: string, value: TtsResult): void {
  if (ttsCache.size >= MAX_TTS_CACHE_ENTRIES) {
    const oldestKey = ttsCache.keys().next().value;
    if (oldestKey) ttsCache.delete(oldestKey);
  }
  ttsCache.set(key, value);
}

export interface TtsRequest {
  text: string;
  spokenText?: string;
  speaker: SpeakerId;
  mood: MoodType;
  deliveryNote: string;
}

export interface TtsResult {
  audioBase64: string;
  mimeType: string;
  provider: Exclude<VoiceProviderType, 'browser'>;
}

/**
 * Distinct ElevenLabs premade voices separated by gender & role:
 * - narrator (male): George
 * - knight (male): Daniel
 * - mint (female): Jessica
 * - tape / พี่พราว (female): Sarah (+ cassette bandpass & hiss)
 */
function getElevenLabsVoiceId(speaker: SpeakerId): string {
  const overrides: Record<SpeakerId, string | undefined> = {
    narrator: process.env.ELEVENLABS_VOICE_NARRATOR,
    mint: process.env.ELEVENLABS_VOICE_MINT,
    knight: process.env.ELEVENLABS_VOICE_KNIGHT,
    tape: process.env.ELEVENLABS_VOICE_TAPE,
  };
  const defaults: Record<SpeakerId, string> = {
    narrator: 'JBFqnCBsd6RMkjVDRZzb', // George (male, deep narrative)
    mint: 'cgSgspJ2msm6clMCkdW9', // Jessica (female, expressive)
    knight: 'onwK4e9ZLuTAKqWW03F9', // Daniel (male, calm authoritative)
    tape: 'EXAVITQu4vr4xnSDxMaL', // Sarah (female, soft + cassette filter)
  };
  return overrides[speaker]?.trim() || defaults[speaker];
}

function getSafeGenderFallbackVoiceId(speaker: SpeakerId): string {
  const gender = CLUBROOM_404_BLUEPRINT.cast[speaker]?.gender ?? 'male';
  return gender === 'female'
    ? 'EXAVITQu4vr4xnSDxMaL' // Sarah (guaranteed free premade female)
    : 'JBFqnCBsd6RMkjVDRZzb'; // George (guaranteed free premade male)
}

async function callElevenLabsTts(
  apiKey: string,
  voiceId: string,
  modelId: string,
  text: string,
  voiceSettings: Record<string, number | boolean>
): Promise<Response> {
  return fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=mp3_44100_128`,
    {
      method: 'POST',
      headers: {
        'xi-api-key': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        text,
        model_id: modelId,
        voice_settings: voiceSettings,
      }),
    }
  );
}

async function synthesizeWithElevenLabs(
  req: TtsRequest
): Promise<TtsResult | null> {
  const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
  if (!apiKey) return null;

  const modelId = process.env.ELEVENLABS_MODEL_ID?.trim() || 'eleven_v3';
  let voiceId = getElevenLabsVoiceId(req.speaker);
  const inputText = (req.spokenText || req.text).trim();

  const stability =
    req.mood === 'panic' || req.mood === 'whisper' ? 0.36 : 0.48;
  const voiceSettings: Record<string, number | boolean> = {
    stability,
    similarity_boost: 0.78,
  };
  if (modelId !== 'eleven_v4') {
    voiceSettings.style = req.mood === 'calm' ? 0.25 : 0.52;
  }

  const retryDelays = [700, 1400];

  try {
    for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
      const res = await callElevenLabsTts(
        apiKey,
        voiceId,
        modelId,
        inputText,
        voiceSettings
      );

      if (res.ok) {
        const arrayBuffer = await res.arrayBuffer();
        const audioBase64 = Buffer.from(arrayBuffer).toString('base64');
        return {
          audioBase64,
          mimeType: 'audio/mpeg',
          provider: 'elevenlabs',
        };
      }

      // Retry transient concurrency/rate-limit (429) with backoff
      if (res.status === 429 && attempt < retryDelays.length) {
        await new Promise((r) => setTimeout(r, retryDelays[attempt]));
        continue;
      }

      // If voice ID is unavailable on the plan (402/404), retry once with safe gender premade
      if ((res.status === 402 || res.status === 404) && attempt === 0) {
        const fallbackVoice = getSafeGenderFallbackVoiceId(req.speaker);
        if (fallbackVoice !== voiceId) {
          voiceId = fallbackVoice;
          continue;
        }
      }

      const errText = await res.text().catch(() => '');
      console.warn(
        `[iVoice TTS] ElevenLabs HTTP ${res.status}: ${errText.slice(0, 200)}`
      );
      return null;
    }

    return null;
  } catch (error) {
    console.warn('[iVoice TTS] ElevenLabs error, falling back:', error);
    return null;
  }
}

async function synthesizeWithGemini(req: TtsRequest): Promise<TtsResult | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;

  try {
    const ai = new GoogleGenAI({ apiKey });
    const model = process.env.IVOICE_TTS_MODEL || 'gemini-2.5-flash-preview-tts';
    const castMember = CLUBROOM_404_BLUEPRINT.cast[req.speaker];
    const voiceName = castMember?.voiceName || 'Charon';
    const cleanText = req.text.replace(/\[[^\]]+\]/g, '').trim();

    const directedPrompt = `พูดภาษาไทยตามอารมณ์และจังหวะนี้ (ห้ามอ่านคำสั่งออกเสียง อ่านเฉพาะบทพูด และเว้นจังหวะตามเครื่องหมาย ... ให้ชัด):
[อารมณ์: ${req.mood} | วิธีพากย์: ${req.deliveryNote}]
"${cleanText}"`;

    const response = await ai.models.generateContent({
      model,
      contents: directedPrompt,
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName,
            },
          },
        },
      },
    });

    const parts = response.candidates?.[0]?.content?.parts ?? [];
    for (const part of parts) {
      const inlineData = part.inlineData;
      if (inlineData?.data) {
        const mime = inlineData.mimeType || 'audio/pcm;rate=24000';
        if (mime.includes('wav')) {
          return {
            audioBase64: inlineData.data,
            mimeType: 'audio/wav',
            provider: 'gemini',
          };
        }
        return {
          audioBase64: pcm16ToWavBase64(inlineData.data, 24000, 1),
          mimeType: 'audio/wav',
          provider: 'gemini',
        };
      }
    }

    return null;
  } catch (error) {
    console.warn('[iVoice TTS] Gemini TTS error:', error);
    return null;
  }
}

/**
 * Provider-agnostic speech synthesis:
 * Priority 1: ElevenLabs (eleven_v3 / eleven_v4 with Thai + audio tags)
 * Priority 2: Gemini 2.5 Flash Preview TTS
 * Priority 3: null (client uses browser SpeechSynthesis fallback)
 */
export async function synthesizeSpeech(
  req: TtsRequest
): Promise<TtsResult | null> {
  const cacheKey = getTtsCacheKey(req);
  const cached = ttsCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const eleven = await synthesizeWithElevenLabs(req);
  if (eleven) {
    setTtsCache(cacheKey, eleven);
    return eleven;
  }

  const gemini = await synthesizeWithGemini(req);
  if (gemini) {
    setTtsCache(cacheKey, gemini);
    return gemini;
  }

  return null;
}
