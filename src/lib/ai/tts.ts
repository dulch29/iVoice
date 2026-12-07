import { createHash } from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { CLUBROOM_404_BLUEPRINT } from '@/stories/clubroom-404';
import { getStoryById } from '@/stories/registry';
import type { MoodType, SpeakerId, VoiceProviderType } from '@/stories/types';
import {
  getGeminiKeyCount,
  runWithGeminiKeyFailover,
} from './gemini-keys';
import { pcm16ToWavBase64 } from './wav';

const MAX_TTS_CACHE_ENTRIES = 60;
const ELEVENLABS_COOLDOWN_MS = 5 * 60_000;
const GEMINI_TTS_COOLDOWN_MS = 10 * 60_000;
const ttsCache = new Map<string, TtsResult>();
let elevenLabsCooldownUntil = 0;
let geminiTtsCooldownUntil = 0;

export interface TtsRequest {
  storyId?: string;
  text: string;
  spokenText?: string;
  speaker: SpeakerId;
  mood: MoodType;
  deliveryNote: string;
  voiceName?: string;
  gender?: 'male' | 'female';
}

export interface TtsResult {
  audioBase64: string;
  mimeType: string;
  provider: Exclude<VoiceProviderType, 'browser'>;
}

function resolveCastMetadata(req: TtsRequest): {
  gender: 'male' | 'female';
  voiceName: string;
} {
  const story = req.storyId ? getStoryById(req.storyId) : undefined;
  const castMember =
    story?.cast[req.speaker] ?? CLUBROOM_404_BLUEPRINT.cast[req.speaker];

  return {
    gender: req.gender ?? castMember?.gender ?? 'male',
    voiceName: req.voiceName ?? castMember?.voiceName ?? 'Charon',
  };
}

function getTtsCacheKey(
  req: TtsRequest,
  voiceName: string,
  gender: 'male' | 'female'
): string {
  const providerTag = process.env.ELEVENLABS_API_KEY?.trim()
    ? `eleven:${process.env.ELEVENLABS_MODEL_ID?.trim() || 'eleven_v3'}:${gender}`
    : `gemini:${voiceName}`;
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

/**
 * Distinct ElevenLabs premade voices separated by gender & role.
 */
function getElevenLabsVoiceId(
  speaker: SpeakerId,
  gender: 'male' | 'female'
): string {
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
  if (overrides[speaker]?.trim()) {
    return overrides[speaker]!.trim();
  }
  // Respect per-story gender override if different from default role gender
  if (speaker === 'mint' || speaker === 'tape') {
    return gender === 'male' ? defaults.knight : defaults[speaker];
  }
  return gender === 'female' ? defaults.tape : defaults[speaker];
}

function getSafeGenderFallbackVoiceId(gender: 'male' | 'female'): string {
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
  req: TtsRequest,
  gender: 'male' | 'female'
): Promise<{ result: TtsResult | null; reason?: string }> {
  const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
  if (!apiKey) return { result: null, reason: 'missing_elevenlabs_key' };
  if (Date.now() < elevenLabsCooldownUntil) {
    return { result: null, reason: 'elevenlabs_cooldown' };
  }

  const modelId = process.env.ELEVENLABS_MODEL_ID?.trim() || 'eleven_v3';
  let voiceId = getElevenLabsVoiceId(req.speaker, gender);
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
          result: {
            audioBase64,
            mimeType: 'audio/mpeg',
            provider: 'elevenlabs',
          },
        };
      }

      if (res.status === 429 && attempt < retryDelays.length) {
        await new Promise((r) => setTimeout(r, retryDelays[attempt]));
        continue;
      }

      if ((res.status === 402 || res.status === 404) && attempt === 0) {
        const fallbackVoice = getSafeGenderFallbackVoiceId(gender);
        if (fallbackVoice !== voiceId) {
          voiceId = fallbackVoice;
          continue;
        }
      }

      const errText = await res.text().catch(() => '');
      if (res.status === 401 || res.status === 402) {
        elevenLabsCooldownUntil = Date.now() + ELEVENLABS_COOLDOWN_MS;
      }
      console.warn(
        `[iVoice TTS] ElevenLabs HTTP ${res.status}: ${errText.slice(0, 200)}`
      );
      return { result: null, reason: `elevenlabs_http_${res.status}` };
    }

    return { result: null, reason: 'elevenlabs_exhausted' };
  } catch (error) {
    console.warn('[iVoice TTS] ElevenLabs error, falling back:', error);
    return { result: null, reason: 'elevenlabs_exception' };
  }
}

async function synthesizeWithGemini(
  req: TtsRequest,
  voiceName: string
): Promise<{ result: TtsResult | null; reason?: string }> {
  if (getGeminiKeyCount() === 0) {
    return { result: null, reason: 'missing_gemini_key' };
  }
  if (Date.now() < geminiTtsCooldownUntil) {
    return { result: null, reason: 'gemini_tts_cooldown' };
  }

  try {
    const model = process.env.IVOICE_TTS_MODEL || 'gemini-2.5-flash-preview-tts';
    const cleanText = req.text
      .replace(/\[[^\]]+\]/g, '')
      .replace(/[&<>"]/g, ' ')
      .trim();

    const directedPrompt = `พูดภาษาไทยตามอารมณ์และจังหวะนี้ (ห้ามอ่านคำสั่งออกเสียง อ่านเฉพาะบทพูด และเว้นจังหวะตามเครื่องหมาย ... ให้ชัด):
[อารมณ์: ${req.mood} | วิธีพากย์: ${req.deliveryNote}]
"${cleanText}"`;

    const response = await runWithGeminiKeyFailover(async (apiKey) => {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { apiVersion: 'v1beta' },
      });
      return ai.models.generateContent({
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
    });

    const parts = response.candidates?.[0]?.content?.parts ?? [];
    for (const part of parts) {
      const inlineData = part.inlineData;
      if (inlineData?.data) {
        const mime = inlineData.mimeType || 'audio/pcm;rate=24000';
        if (mime.includes('wav')) {
          return {
            result: {
              audioBase64: inlineData.data,
              mimeType: 'audio/wav',
              provider: 'gemini',
            },
          };
        }
        return {
          result: {
            audioBase64: pcm16ToWavBase64(inlineData.data, 24000, 1),
            mimeType: 'audio/wav',
            provider: 'gemini',
          },
        };
      }
    }

    return { result: null, reason: 'gemini_empty_audio' };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error ?? '');
    if (/429|RESOURCE_EXHAUSTED|quota/i.test(msg)) {
      geminiTtsCooldownUntil = Date.now() + GEMINI_TTS_COOLDOWN_MS;
    }
    console.warn('[iVoice TTS] Gemini TTS error:', error);
    return { result: null, reason: 'gemini_exception' };
  }
}

async function synthesizeWithEdgeTts(
  req: TtsRequest,
  gender: 'male' | 'female'
): Promise<{ result: TtsResult | null; reason?: string }> {
  // th-TH-PremwadeeNeural intermittently drops WS on long Thai lines; route female to gtts directly if needed
  if (gender === 'female') {
    return { result: null, reason: 'edge_female_skipped' };
  }
  try {
    const voice = 'th-TH-NiwatNeural';
    const cleanText = req.text
      .replace(/\[[^\]]+\]/g, '')
      .replace(/[&<>"]/g, ' ')
      .trim();
    const tts = new MsEdgeTTS();
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);

    const { audioStream } = tts.toStream(cleanText);

    const chunks: Buffer[] = [];
    try {
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => {
          audioStream.destroy();
          reject(new Error('edge_tts_timeout'));
        }, 6000);
        audioStream.on('data', (chunk: Buffer) => {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        });
        audioStream.on('end', () => {
          clearTimeout(timeout);
          resolve();
        });
        audioStream.on('error', (err: Error) => {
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

    const audioBuffer = Buffer.concat(chunks);
    if (audioBuffer.length === 0) {
      return { result: null, reason: 'edge_empty_audio' };
    }

    return {
      result: {
        audioBase64: audioBuffer.toString('base64'),
        mimeType: 'audio/mpeg',
        provider: 'edge',
      },
    };
  } catch (error) {
    console.warn('[iVoice TTS] Edge Neural TTS error:', error);
    return { result: null, reason: 'edge_exception' };
  }
}

function splitTextForGtts(text: string, maxLen = 170): string[] {
  const cleaned = text.replace(/\[[^\]]+\]/g, '').replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxLen) return [cleaned];

  const pieces = cleaned.split(/(?<=[.!?…\s])/).filter(Boolean);
  const chunks: string[] = [];
  let current = '';

  for (const piece of pieces) {
    if ((current + piece).length > maxLen && current.trim()) {
      chunks.push(current.trim());
      current = piece;
    } else {
      current += piece;
    }
  }
  if (current.trim()) chunks.push(current.trim());

  // Hard-split any remaining overly long chunk
  const finalChunks: string[] = [];
  for (const c of chunks) {
    if (c.length <= maxLen) {
      finalChunks.push(c);
    } else {
      for (let i = 0; i < c.length; i += maxLen) {
        finalChunks.push(c.slice(i, i + maxLen));
      }
    }
  }
  return finalChunks;
}

async function synthesizeWithGoogleTranslateTts(
  req: TtsRequest
): Promise<{ result: TtsResult | null; reason?: string }> {
  try {
    const chunks = splitTextForGtts(req.text, 170);
    const buffers: Buffer[] = [];

    for (const chunk of chunks) {
      if (!chunk) continue;
      const url = `https://translate.google.com/translate_tts?ie=UTF-8&tl=th&client=tw-ob&q=${encodeURIComponent(chunk)}`;
      const res = await fetch(url, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        },
      });
      if (!res.ok) {
        return { result: null, reason: `gtts_http_${res.status}` };
      }
      buffers.push(Buffer.from(await res.arrayBuffer()));
    }

    const merged = Buffer.concat(buffers);
    if (merged.length === 0) {
      return { result: null, reason: 'gtts_empty_audio' };
    }

    return {
      result: {
        audioBase64: merged.toString('base64'),
        mimeType: 'audio/mpeg',
        provider: 'gtts',
      },
    };
  } catch (error) {
    console.warn('[iVoice TTS] Google Thai TTS error:', error);
    return { result: null, reason: 'gtts_exception' };
  }
}

function logTtsTelemetry(payload: {
  storyId?: string;
  speaker: SpeakerId;
  provider: VoiceProviderType;
  cacheHit: boolean;
  latencyMs: number;
  fallbackReason?: string;
}): void {
  console.info(JSON.stringify({ event: 'tts.synthesize', ...payload }));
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
  const startedAt = Date.now();
  const { gender, voiceName } = resolveCastMetadata(req);
  const cacheKey = getTtsCacheKey(req, voiceName, gender);
  const cached = ttsCache.get(cacheKey);
  if (cached) {
    logTtsTelemetry({
      storyId: req.storyId,
      speaker: req.speaker,
      provider: cached.provider,
      cacheHit: true,
      latencyMs: Date.now() - startedAt,
    });
    return cached;
  }

  const eleven = await synthesizeWithElevenLabs(req, gender);
  if (eleven.result) {
    setTtsCache(cacheKey, eleven.result);
    logTtsTelemetry({
      storyId: req.storyId,
      speaker: req.speaker,
      provider: 'elevenlabs',
      cacheHit: false,
      latencyMs: Date.now() - startedAt,
    });
    return eleven.result;
  }

  const gemini = await synthesizeWithGemini(req, voiceName);
  if (gemini.result) {
    setTtsCache(cacheKey, gemini.result);
    logTtsTelemetry({
      storyId: req.storyId,
      speaker: req.speaker,
      provider: 'gemini',
      cacheHit: false,
      latencyMs: Date.now() - startedAt,
      fallbackReason: eleven.reason,
    });
    return gemini.result;
  }

  const edge = await synthesizeWithEdgeTts(req, gender);
  if (edge.result) {
    setTtsCache(cacheKey, edge.result);
    logTtsTelemetry({
      storyId: req.storyId,
      speaker: req.speaker,
      provider: 'edge',
      cacheHit: false,
      latencyMs: Date.now() - startedAt,
      fallbackReason: gemini.reason ?? eleven.reason,
    });
    return edge.result;
  }

  const gtts = await synthesizeWithGoogleTranslateTts(req);
  if (gtts.result) {
    setTtsCache(cacheKey, gtts.result);
    logTtsTelemetry({
      storyId: req.storyId,
      speaker: req.speaker,
      provider: 'gtts',
      cacheHit: false,
      latencyMs: Date.now() - startedAt,
      fallbackReason: edge.reason ?? gemini.reason ?? eleven.reason,
    });
    return gtts.result;
  }

  logTtsTelemetry({
    storyId: req.storyId,
    speaker: req.speaker,
    provider: 'browser',
    cacheHit: false,
    latencyMs: Date.now() - startedAt,
    fallbackReason: gtts.reason ?? edge.reason ?? gemini.reason ?? eleven.reason,
  });
  return null;
}
