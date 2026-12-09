import { createHash } from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { CLUBROOM_404_BLUEPRINT } from '@/stories/clubroom-404';
import { getStoryById } from '@/stories/registry';
import type { MoodType, SpeakerId, VoiceProviderType } from '@/stories/types';
import {
  getAvailableElevenLabsKeys,
  getElevenLabsKeyCount,
  markElevenLabsKeyCooldown,
} from './elevenlabs-keys';
import {
  getGeminiKeyCount,
  getOrderedGeminiKeys,
  isRateLimitError,
  markGeminiKeyRateLimited,
} from './gemini-keys';
import { normalizeThaiForTts, splitThaiForGtts } from './thai-tts-normalize';
import {
  type CacheLayer,
  type CachedTtsAudio,
  getCachedTtsAudio,
  storeCachedTtsAudio,
} from './tts-cache';
import { pcm16ToWavBase64 } from './wav';

const GEMINI_TTS_COOLDOWN_MS = 10 * 60_000;
const OPENAI_TTS_COOLDOWN_MS = 5 * 60_000;
const AZURE_TTS_COOLDOWN_MS = 5 * 60_000;

const ELEVENLABS_TIMEOUT_MS = 8_000;
const GEMINI_TTS_TIMEOUT_MS = 12_000;
const OPENAI_TTS_TIMEOUT_MS = 8_000;
const AZURE_TTS_TIMEOUT_MS = 6_000;

let geminiTtsCooldownUntil = 0;
let openaiTtsCooldownUntil = 0;
let azureTtsCooldownUntil = 0;

export type TtsRoutingMode = 'balanced' | 'elevenlabs_first' | 'economy';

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

export type TtsResult = CachedTtsAudio;

export function getTtsRoutingMode(): TtsRoutingMode {
  const raw = process.env.IVOICE_TTS_ROUTING?.trim().toLowerCase();
  if (raw === 'elevenlabs_first' || raw === 'economy' || raw === 'balanced') {
    return raw;
  }
  return 'balanced';
}

export function isOpenAiTtsConfigured(): boolean {
  return Boolean(process.env.OPENAI_API_KEY?.trim());
}

export function isAzureTtsConfigured(): boolean {
  return Boolean(
    process.env.AZURE_SPEECH_KEY?.trim() &&
      process.env.AZURE_SPEECH_REGION?.trim()
  );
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
  // Provider-agnostic key so Blob-cached high-quality audio is still served even after a provider's credits expire
  const raw = `v2|${req.speaker}|${gender}|${voiceName}|${req.mood}|${(req.spokenText || req.text).trim()}`;
  return createHash('sha256').update(raw).digest('hex');
}

function shouldPrioritizeElevenLabs(
  req: TtsRequest,
  gender: 'male' | 'female',
  routingMode: TtsRoutingMode
): boolean {
  if (getElevenLabsKeyCount() === 0) return false;
  if (routingMode === 'elevenlabs_first') return true;
  if (routingMode === 'economy') return false;

  // 'balanced': preserve ElevenLabs credits for female voices, ghost/tape lines,
  // and high-tension whisper/panic beats; route routine male narration to Tier 2 first
  // (only if a Tier 2 expressive provider is actually configured).
  const hasTier2 =
    getGeminiKeyCount() > 0 || isOpenAiTtsConfigured() || isAzureTtsConfigured();
  if (!hasTier2) return true;

  return (
    gender === 'female' ||
    req.speaker === 'tape' ||
    req.mood === 'whisper' ||
    req.mood === 'panic'
  );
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
      signal: AbortSignal.timeout(ELEVENLABS_TIMEOUT_MS),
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
  if (getElevenLabsKeyCount() === 0) {
    return { result: null, reason: 'missing_elevenlabs_key' };
  }
  const availableKeys = getAvailableElevenLabsKeys();
  if (availableKeys.length === 0) {
    return { result: null, reason: 'elevenlabs_all_keys_cooldown' };
  }

  const modelId = process.env.ELEVENLABS_MODEL_ID?.trim() || 'eleven_v3';
  const inputText = normalizeThaiForTts(req.spokenText || req.text, {
    keepAudioTags: true,
  });

  const stability =
    req.mood === 'panic' || req.mood === 'whisper' ? 0.36 : 0.48;
  const voiceSettings: Record<string, number | boolean> = {
    stability,
    similarity_boost: 0.78,
  };
  if (modelId !== 'eleven_v4') {
    voiceSettings.style = req.mood === 'calm' ? 0.25 : 0.52;
  }

  let lastReason = 'elevenlabs_exhausted';

  for (let keyIdx = 0; keyIdx < availableKeys.length; keyIdx++) {
    const apiKey = availableKeys[keyIdx];
    const hasMoreKeys = keyIdx < availableKeys.length - 1;
    let voiceId = getElevenLabsVoiceId(req.speaker, gender);
    let retriedFallbackVoice = false;

    try {
      for (let attempt = 0; attempt < 2; attempt++) {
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

        if (res.status === 429) {
          markElevenLabsKeyCooldown(apiKey, 'rate_limit');
          lastReason = 'elevenlabs_http_429';
          if (hasMoreKeys) break; // Fail over immediately to next key
          if (attempt === 0) {
            await new Promise((r) => setTimeout(r, 800));
            continue;
          }
          break;
        }

        if ((res.status === 402 || res.status === 404) && !retriedFallbackVoice) {
          const fallbackVoice = getSafeGenderFallbackVoiceId(gender);
          if (fallbackVoice !== voiceId) {
            voiceId = fallbackVoice;
            retriedFallbackVoice = true;
            continue;
          }
        }

        const errText = await res.text().catch(() => '');
        if (res.status === 401 || res.status === 402) {
          markElevenLabsKeyCooldown(apiKey, 'quota');
        }
        console.warn(
          `[iVoice TTS] ElevenLabs key#${keyIdx + 1} HTTP ${res.status}: ${errText.slice(0, 200)}`
        );
        lastReason = `elevenlabs_http_${res.status}`;
        break;
      }
    } catch (error) {
      console.warn(`[iVoice TTS] ElevenLabs key#${keyIdx + 1} error:`, error);
      lastReason = 'elevenlabs_exception';
    }
  }

  return { result: null, reason: lastReason };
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

  const model = process.env.IVOICE_TTS_MODEL || 'gemini-2.5-flash-preview-tts';
  const cleanText = normalizeThaiForTts(req.text);
  const directedPrompt = `พูดภาษาไทยตามอารมณ์และจังหวะนี้ (ห้ามอ่านคำสั่งออกเสียง อ่านเฉพาะบทพูด และเว้นจังหวะตามเครื่องหมาย ... ให้ชัด):
[อารมณ์: ${req.mood} | วิธีพากย์: ${req.deliveryNote}]
"${cleanText}"`;

  const keys = getOrderedGeminiKeys().slice(0, 3);
  let rateLimitedCount = 0;

  for (let i = 0; i < keys.length; i++) {
    const apiKey = keys[i];
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { apiVersion: 'v1beta' },
      });
      const response = await Promise.race([
        ai.models.generateContent({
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
        }),
        new Promise<never>((_, reject) => {
          timeoutId = setTimeout(
            () => reject(new Error('gemini_tts_timeout')),
            GEMINI_TTS_TIMEOUT_MS
          );
        }),
      ]);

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
      if (msg === 'gemini_tts_timeout') {
        console.warn(
          `[iVoice TTS] Gemini TTS timed out after ${GEMINI_TTS_TIMEOUT_MS}ms, falling back`
        );
        return { result: null, reason: 'gemini_tts_timeout' };
      }
      if (isRateLimitError(error)) {
        rateLimitedCount += 1;
        markGeminiKeyRateLimited(apiKey, GEMINI_TTS_COOLDOWN_MS);
        console.warn(`[iVoice TTS] Gemini TTS key#${i + 1} rate-limited`);
        continue;
      }
      console.warn(`[iVoice TTS] Gemini TTS key#${i + 1} error:`, error);
      if (i < keys.length - 1) continue;
      return { result: null, reason: 'gemini_exception' };
    } finally {
      if (timeoutId !== undefined) clearTimeout(timeoutId);
    }
  }

  if (rateLimitedCount >= keys.length) {
    geminiTtsCooldownUntil = Date.now() + GEMINI_TTS_COOLDOWN_MS;
    return { result: null, reason: 'gemini_rate_limited' };
  }

  return { result: null, reason: 'gemini_exception' };
}

function getOpenAiVoice(
  speaker: SpeakerId,
  gender: 'male' | 'female'
): string {
  if (gender === 'female') {
    return speaker === 'tape' ? 'shimmer' : 'nova';
  }
  if (speaker === 'knight') return 'ash';
  return 'onyx';
}

function buildOpenAiInstructions(req: TtsRequest): string {
  const moodGuide: Record<MoodType, string> = {
    whisper: 'Whisper softly in Thai with an eerie, trembling horror tone. Pause clearly on commas.',
    panic: 'Speak urgently in Thai with a shaken, breathless, terrified voice.',
    tense: 'Speak in Thai with a low, guarded, suspenseful voice.',
    eerie: 'Speak slowly in Thai with a calm yet unsettling, haunting tone.',
    revelation: 'Speak in Thai with quiet shock and heavy realization.',
    calm: 'Speak naturally in Thai with a steady, grounded storytelling tone.',
  };
  const note = req.deliveryNote?.trim();
  return note ? `${moodGuide[req.mood]} Direction: ${note}` : moodGuide[req.mood];
}

async function synthesizeWithOpenAi(
  req: TtsRequest,
  gender: 'male' | 'female'
): Promise<{ result: TtsResult | null; reason?: string }> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) return { result: null, reason: 'missing_openai_key' };
  if (Date.now() < openaiTtsCooldownUntil) {
    return { result: null, reason: 'openai_tts_cooldown' };
  }

  const model = process.env.OPENAI_TTS_MODEL?.trim() || 'gpt-4o-mini-tts';
  const voice = getOpenAiVoice(req.speaker, gender);
  const input = normalizeThaiForTts(req.text);
  const instructions = buildOpenAiInstructions(req);

  try {
    const res = await fetch('https://api.openai.com/v1/audio/speech', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(OPENAI_TTS_TIMEOUT_MS),
      body: JSON.stringify({
        model,
        voice,
        input,
        instructions,
        response_format: 'mp3',
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      if (res.status === 401 || res.status === 402 || res.status === 429) {
        openaiTtsCooldownUntil = Date.now() + OPENAI_TTS_COOLDOWN_MS;
      }
      console.warn(
        `[iVoice TTS] OpenAI HTTP ${res.status}: ${errText.slice(0, 200)}`
      );
      return { result: null, reason: `openai_http_${res.status}` };
    }

    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0) {
      return { result: null, reason: 'openai_empty_audio' };
    }

    return {
      result: {
        audioBase64: buf.toString('base64'),
        mimeType: 'audio/mpeg',
        provider: 'openai',
      },
    };
  } catch (error) {
    console.warn('[iVoice TTS] OpenAI TTS error:', error);
    return { result: null, reason: 'openai_exception' };
  }
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function getAzureVoice(
  speaker: SpeakerId,
  gender: 'male' | 'female'
): string {
  if (gender === 'female') {
    return speaker === 'tape' ? 'th-TH-AcharaNeural' : 'th-TH-PremwadeeNeural';
  }
  return 'th-TH-NiwatNeural';
}

function getNeuralProsody(
  speaker: SpeakerId,
  gender: 'male' | 'female',
  mood: MoodType
): { rate: string; pitch: string } {
  if (gender === 'female') {
    if (mood === 'whisper') return { rate: '-14%', pitch: '-4Hz' };
    if (mood === 'panic') return { rate: '+8%', pitch: '+6Hz' };
    if (mood === 'tense') return { rate: '+1%', pitch: '+2Hz' };
    if (mood === 'eerie' || speaker === 'tape') {
      return { rate: '-10%', pitch: '-3Hz' };
    }
    return { rate: '-3%', pitch: '0Hz' };
  }

  if (speaker === 'narrator') {
    if (mood === 'whisper') return { rate: '-15%', pitch: '-7Hz' };
    if (mood === 'panic') return { rate: '+2%', pitch: '-2Hz' };
    if (mood === 'tense') return { rate: '-8%', pitch: '-4Hz' };
    return { rate: '-10%', pitch: '-5Hz' };
  }

  if (mood === 'panic') return { rate: '+9%', pitch: '+5Hz' };
  if (mood === 'tense') return { rate: '+2%', pitch: '+3Hz' };
  if (mood === 'whisper') return { rate: '-12%', pitch: '-3Hz' };
  return { rate: '-3%', pitch: '+2Hz' };
}

async function synthesizeWithAzure(
  req: TtsRequest,
  gender: 'male' | 'female'
): Promise<{ result: TtsResult | null; reason?: string }> {
  const key = process.env.AZURE_SPEECH_KEY?.trim();
  const region = process.env.AZURE_SPEECH_REGION?.trim();
  if (!key || !region) {
    return { result: null, reason: 'missing_azure_config' };
  }
  if (Date.now() < azureTtsCooldownUntil) {
    return { result: null, reason: 'azure_tts_cooldown' };
  }

  const voice = getAzureVoice(req.speaker, gender);
  const prosody = getNeuralProsody(req.speaker, gender, req.mood);
  const cleanText = normalizeThaiForTts(req.text);
  // Turn clause commas into natural dramatic pauses in SSML
  const ssmlBody = escapeXml(cleanText).replace(
    /,\s+/g,
    '<break time="320ms"/> '
  );
  const ssml = `<speak version="1.0" xml:lang="th-TH"><voice name="${voice}"><prosody rate="${prosody.rate}" pitch="${prosody.pitch}">${ssmlBody}</prosody></voice></speak>`;

  try {
    const res = await fetch(
      `https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`,
      {
        method: 'POST',
        headers: {
          'Ocp-Apim-Subscription-Key': key,
          'Content-Type': 'application/ssml+xml',
          'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
          'User-Agent': 'iVoice/1.0',
        },
        signal: AbortSignal.timeout(AZURE_TTS_TIMEOUT_MS),
        body: ssml,
      }
    );

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      if (res.status === 401 || res.status === 403 || res.status === 429) {
        azureTtsCooldownUntil = Date.now() + AZURE_TTS_COOLDOWN_MS;
      }
      console.warn(
        `[iVoice TTS] Azure HTTP ${res.status}: ${errText.slice(0, 200)}`
      );
      return { result: null, reason: `azure_http_${res.status}` };
    }

    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0) {
      return { result: null, reason: 'azure_empty_audio' };
    }

    return {
      result: {
        audioBase64: buf.toString('base64'),
        mimeType: 'audio/mpeg',
        provider: 'azure',
      },
    };
  } catch (error) {
    console.warn('[iVoice TTS] Azure TTS error:', error);
    return { result: null, reason: 'azure_exception' };
  }
}

async function synthesizeEdgeChunk(
  voice: string,
  text: string,
  prosody: { rate: string; pitch: string }
): Promise<Buffer> {
  const tts = new MsEdgeTTS();
  await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
  const { audioStream } = tts.toStream(text, prosody);

  const chunks: Buffer[] = [];
  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        audioStream.destroy();
        reject(new Error('edge_tts_timeout'));
      }, 5000);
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

  return Buffer.concat(chunks);
}

async function synthesizeWithEdgeTts(
  req: TtsRequest,
  gender: 'male' | 'female'
): Promise<{ result: TtsResult | null; reason?: string }> {
  const voice =
    gender === 'female' ? 'th-TH-PremwadeeNeural' : 'th-TH-NiwatNeural';
  const prosody = getNeuralProsody(req.speaker, gender, req.mood);
  // PremwadeeNeural drops WS on long Thai utterances; splitting into <=110-char chunks keeps it stable.
  const chunks =
    gender === 'female'
      ? splitThaiForGtts(req.text, 110)
      : [normalizeThaiForTts(req.text)].filter(Boolean);

  if (chunks.length === 0) {
    return { result: null, reason: 'edge_empty_text' };
  }

  try {
    const audioBuffers: Buffer[] = [];
    for (const chunk of chunks) {
      let chunkBuf: Buffer | null = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const buf = await synthesizeEdgeChunk(voice, chunk, prosody);
          if (buf.length > 0) {
            chunkBuf = buf;
            break;
          }
        } catch (err) {
          if (attempt === 1) throw err;
          await new Promise((r) => setTimeout(r, 250));
        }
      }
      if (!chunkBuf) {
        return { result: null, reason: 'edge_empty_audio' };
      }
      audioBuffers.push(chunkBuf);
    }

    const audioBuffer = Buffer.concat(audioBuffers);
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
    console.warn(`[iVoice TTS] Edge Neural TTS (${voice}) error:`, error);
    return { result: null, reason: 'edge_exception' };
  }
}

async function synthesizeWithGoogleTranslateTts(
  req: TtsRequest
): Promise<{ result: TtsResult | null; reason?: string }> {
  try {
    const chunks = splitThaiForGtts(req.text, 160);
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
  cacheLayer: CacheLayer;
  routingMode: TtsRoutingMode;
  latencyMs: number;
  fallbackReason?: string;
}): void {
  console.info(JSON.stringify({ event: 'tts.synthesize', ...payload }));
}

type ProviderStep = {
  name: Exclude<VoiceProviderType, 'browser'>;
  run: () => Promise<{ result: TtsResult | null; reason?: string }>;
};

/**
 * Provider-agnostic speech synthesis with L1 RAM + L2 Vercel Blob cache,
 * Smart Routing, ElevenLabs multi-key failover, and expressive Thai fallbacks:
 *   High-priority lines: ElevenLabs -> Gemini -> OpenAI -> Azure -> Edge (M/F) -> gTTS
 *   Routine lines (balanced): Gemini -> OpenAI -> Azure -> ElevenLabs -> Edge (M/F) -> gTTS
 */
export async function synthesizeSpeech(
  req: TtsRequest
): Promise<TtsResult | null> {
  const startedAt = Date.now();
  const routingMode = getTtsRoutingMode();
  const { gender, voiceName } = resolveCastMetadata(req);
  const cacheKey = getTtsCacheKey(req, voiceName, gender);

  const cached = await getCachedTtsAudio(cacheKey);
  if (cached) {
    logTtsTelemetry({
      storyId: req.storyId,
      speaker: req.speaker,
      provider: cached.result.provider,
      cacheLayer: cached.layer,
      routingMode,
      latencyMs: Date.now() - startedAt,
    });
    return cached.result;
  }

  const elevenStep: ProviderStep = {
    name: 'elevenlabs',
    run: () => synthesizeWithElevenLabs(req, gender),
  };
  const tier2Steps: ProviderStep[] = [
    { name: 'gemini', run: () => synthesizeWithGemini(req, voiceName) },
    { name: 'openai', run: () => synthesizeWithOpenAi(req, gender) },
    { name: 'azure', run: () => synthesizeWithAzure(req, gender) },
  ];
  const freeSteps: ProviderStep[] = [
    { name: 'edge', run: () => synthesizeWithEdgeTts(req, gender) },
    { name: 'gtts', run: () => synthesizeWithGoogleTranslateTts(req) },
  ];

  const pipeline: ProviderStep[] = shouldPrioritizeElevenLabs(
    req,
    gender,
    routingMode
  )
    ? [elevenStep, ...tier2Steps, ...freeSteps]
    : [...tier2Steps, elevenStep, ...freeSteps];

  let lastReason: string | undefined;

  for (const step of pipeline) {
    const attempt = await step.run();
    if (attempt.result) {
      storeCachedTtsAudio(cacheKey, attempt.result);
      logTtsTelemetry({
        storyId: req.storyId,
        speaker: req.speaker,
        provider: attempt.result.provider,
        cacheLayer: 'miss',
        routingMode,
        latencyMs: Date.now() - startedAt,
        fallbackReason: lastReason,
      });
      return attempt.result;
    }
    if (attempt.reason) {
      lastReason = attempt.reason;
    }
  }

  logTtsTelemetry({
    storyId: req.storyId,
    speaker: req.speaker,
    provider: 'browser',
    cacheLayer: 'miss',
    routingMode,
    latencyMs: Date.now() - startedAt,
    fallbackReason: lastReason,
  });
  return null;
}
