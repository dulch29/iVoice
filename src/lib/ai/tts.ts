import { createHash } from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { CLUBROOM_404_BLUEPRINT } from '@/stories/clubroom-404';
import { getStoryById } from '@/stories/registry';
import type {
  DirectorTurnResponse,
  MoodType,
  NarrationSegment,
  SpeakerId,
  StoryBlueprint,
  StoryTheme,
  VoiceProviderType,
} from '@/stories/types';
import {
  getAvailableElevenLabsKeys,
  getByokElevenLabsKey,
  getElevenLabsKeyCount,
  markElevenLabsKeyCooldown,
  runWithByokElevenLabsKey,
} from './elevenlabs-keys';
import {
  getAllGeminiKeys,
  getByokGeminiKey,
  getGeminiKeyCount,
  isRateLimitError,
  runWithByokGeminiKey,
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
const LOCAL_TTS_COOLDOWN_MS = 30_000;

const DEFAULT_LOCAL_TTS_TIMEOUT_MS = 15_000;
const FALLBACK_LOCAL_TTS_TIMEOUT_MS = 35_000;
const ELEVENLABS_TIMEOUT_MS = 7_500;
const GEMINI_TTS_TIMEOUT_MS = 7_000;
const OPENAI_TTS_TIMEOUT_MS = 7_000;
const AZURE_TTS_TIMEOUT_MS = 5_000;
const EDGE_TTS_TIMEOUT_MS = 6_000;
const GTTS_TIMEOUT_MS = 5_000;

const ELEVENLABS_STABILITY_BY_MOOD: Record<MoodType, number> = {
  whisper: 0.48,
  panic: 0.42,
  tense: 0.5,
  eerie: 0.5,
  revelation: 0.52,
  calm: 0.58,
};

const ELEVENLABS_COMPANION_STABILITY_BY_MOOD: Record<MoodType, number> = {
  whisper: 0.36,
  panic: 0.24,
  tense: 0.3,
  eerie: 0.32,
  revelation: 0.34,
  calm: 0.36,
};

let localTtsCooldownUntil = 0;
let geminiTtsCooldownUntil = 0;
let openaiTtsCooldownUntil = 0;
let azureTtsCooldownUntil = 0;

// Separate TTS-only cooldown map so Gemini TTS 429s never starve the shared Director LLM key pool
const geminiTtsKeyCooldowns = new Map<string, number>();

// Server-side singleflight map keyed by cacheKey to deduplicate concurrent Co-op requests
const inFlightTts = new Map<string, Promise<TtsResult | null>>();

export function resetTtsStateForTests(): void {
  localTtsCooldownUntil = 0;
  geminiTtsCooldownUntil = 0;
  openaiTtsCooldownUntil = 0;
  azureTtsCooldownUntil = 0;
  geminiTtsKeyCooldowns.clear();
  inFlightTts.clear();
}

export type TtsRoutingMode =
  | 'balanced'
  | 'elevenlabs_first'
  | 'economy'
  | 'cloud_only';

export type VoiceStudioPriority = 'primary' | 'fallback';

export function getVoiceStudioPriority(): VoiceStudioPriority {
  const raw = process.env.VOICESTUDIO_PRIORITY?.trim().toLowerCase();
  if (raw === 'fallback') return 'fallback';
  return 'primary';
}

function getLocalTtsTimeoutMs(): number {
  const configured = Number(process.env.IVOICE_LOCAL_TTS_TIMEOUT_MS);
  if (Number.isFinite(configured) && configured > 0) {
    return configured;
  }
  return getVoiceStudioPriority() === 'fallback'
    ? FALLBACK_LOCAL_TTS_TIMEOUT_MS
    : DEFAULT_LOCAL_TTS_TIMEOUT_MS;
}

export type StaticTtsClipKind =
  | 'zone_enter'
  | 'clash_countdown'
  | 'npc_greeting';

export interface TtsRequest {
  storyId?: string;
  theme?: StoryTheme;
  customTheme?: string;
  text: string;
  spokenText?: string;
  previousText?: string;
  nextText?: string;
  speaker: SpeakerId;
  mood: MoodType;
  deliveryNote: string;
  voiceName?: string;
  gender?: 'male' | 'female';
  /** Optional deterministic key for pre-cached static clips (zone enter, countdown, NPC greeting). */
  staticCacheKey?: string;
  /** Prefer free/local pipeline (Local GPU F5-TTS -> Edge TTS -> gTTS), reserving ElevenLabs for premium/BYOK. */
  preferFreeTts?: boolean;
}

export function getStaticTtsCacheKey(params: {
  kind: StaticTtsClipKind;
  storyId: string;
  targetId: string;
  speaker?: SpeakerId;
  text: string;
}): string {
  const digest = createHash('sha256')
    .update(params.text.trim())
    .digest('hex')
    .slice(0, 16);
  return `static:v1:${params.kind}:${params.storyId}:${params.targetId}:${params.speaker ?? 'narrator'}:${digest}`;
}

type ThemeVoiceEnergy =
  | 'chaotic'
  | 'energetic'
  | 'warm'
  | 'slick'
  | 'custom'
  | 'horror';

function resolveThemeVoiceProfile(req: TtsRequest): {
  energy: ThemeVoiceEnergy;
  thaiStyleHint: string;
  enStyleHint: string;
} {
  const story = req.storyId ? getStoryById(req.storyId) : undefined;
  const theme = req.theme ?? story?.theme;
  const customTheme = (req.customTheme ?? story?.customTheme)?.trim();

  if (theme === 'chaos-meme' || theme === 'panic-comedy') {
    return {
      energy: 'chaotic',
      thaiStyleHint:
        'พากย์โทนตลกกาว บ้าพลัง เว่อร์วัง ตบมุกจังหวะไว เหมือนนักพากย์การ์ตูนหรือซิทคอมสุดปั่น (ห้ามทำเสียงหลอน)',
      enStyleHint:
        'Deliver in an exaggerated, comedic, wild, punchy anime/cartoon comedy voice (never creepy or slow horror).',
    };
  }
  if (theme === 'action-shonen' || theme === 'fantasy-isekai') {
    return {
      energy: 'energetic',
      thaiStyleHint:
        'พากย์โทนอนิเมะแอ็กชัน/แฟนตาซี มันส์ ดุดัน มีพลัง ใส่อารมณ์จัดเต็ม (ห้ามทำเสียงหลอน)',
      enStyleHint:
        'Deliver in an energetic, heroic, dramatic anime action/isekai voice (never flat or creepy horror).',
    };
  }
  if (theme === 'romcom-drama' || theme === 'slice-of-life') {
    return {
      energy: 'warm',
      thaiStyleHint:
        'พากย์โทนรักวุ่น/วัยรุ่น สดใส ขี้เล่น หรือซึ้งเป็นธรรมชาติตามอารมณ์ฉาก (ห้ามทำเสียงหลอน)',
      enStyleHint:
        'Deliver in a warm, playful, expressive teen rom-com/drama voice (never creepy horror).',
    };
  }
  if (theme === 'sci-fi-cyberpunk') {
    return {
      energy: 'slick',
      thaiStyleHint:
        'พากย์โทนไซไฟเท่ๆ คมชัด กระชับ ลุ้นระทึกสไตล์โลกอนาคต',
      enStyleHint:
        'Deliver in a sharp, sleek, cinematic sci-fi voice.',
    };
  }
  if (theme === 'custom') {
    return {
      energy: 'custom',
      thaiStyleHint: customTheme
        ? `พากย์ให้เข้ากับแนว "${customTheme}" อย่างมีสีสันและเป็นธรรมชาติ`
        : 'พากย์อย่างมีชีวิตชีวาและเป็นธรรมชาติตามเนื้อเรื่อง',
      enStyleHint: customTheme
        ? `Match the vocal performance vividly to the "${customTheme}" genre.`
        : 'Deliver vividly and naturally to match the scene.',
    };
  }
  return {
    energy: 'horror',
    thaiStyleHint: '',
    enStyleHint: '',
  };
}

export type TtsResult = CachedTtsAudio;

export function getTtsRoutingMode(): TtsRoutingMode {
  const raw = process.env.IVOICE_TTS_ROUTING?.trim().toLowerCase();
  if (
    raw === 'elevenlabs_first' ||
    raw === 'economy' ||
    raw === 'balanced' ||
    raw === 'cloud_only'
  ) {
    return raw;
  }
  return 'balanced';
}

export function isVoiceStudioConfigured(): boolean {
  return Boolean(process.env.VOICESTUDIO_BASE_URL?.trim());
}

export function isLocalTtsConfigured(): boolean {
  return Boolean(
    process.env.VOICESTUDIO_BASE_URL?.trim() ||
      process.env.IVOICE_LOCAL_TTS_URL?.trim()
  );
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

function isCompanionPlayfulNarrator(req: TtsRequest): boolean {
  if (req.speaker !== 'narrator') return false;
  const story = req.storyId ? getStoryById(req.storyId) : undefined;
  if (story?.companionMode?.enabled) return true;
  const note = req.deliveryNote?.toLowerCase() ?? '';
  return /ไพม่อน|paimon|companion|ร่าเริง|ขี้ตกใจ|ปากไว|ตบมุก|playful|lively|cheerful/.test(
    note
  );
}

function getTtsCacheKey(
  req: TtsRequest,
  voiceName: string,
  gender: 'male' | 'female',
  providerTier: 'local_primary' | 'elevenlabs_primary' | 'tier2_primary'
): string {
  const story = req.storyId ? getStoryById(req.storyId) : undefined;
  const effectiveTheme = req.theme ?? story?.theme ?? '';
  const effectiveCustomTheme =
    (req.customTheme ?? story?.customTheme)?.trim() ?? '';
  const raw = [
    'v4',
    providerTier,
    isCompanionPlayfulNarrator(req) ? 'companion' : 'standard',
    req.storyId ?? '',
    effectiveTheme,
    effectiveCustomTheme,
    req.speaker,
    gender,
    voiceName,
    req.mood,
    req.deliveryNote.trim(),
    (req.spokenText || req.text).trim(),
  ].join('|');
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

  // 'balanced': route consistently per character/gender across all moods so
  // narrator/knight never swap voice actors mid-scene when mood shifts.
  const story = req.storyId ? getStoryById(req.storyId) : undefined;
  const hasTier2 =
    getGeminiKeyCount() > 0 || isOpenAiTtsConfigured() || isAzureTtsConfigured();
  if (!hasTier2) return true;

  return (
    Boolean(story?.innerVoiceMode) ||
    gender === 'female' ||
    req.speaker === 'tape' ||
    isCompanionPlayfulNarrator(req)
  );
}

function extractActingCues(spokenText?: string): string {
  if (!spokenText) return '';
  const matches = spokenText.match(/\[([a-zA-Z]+)\]/g);
  if (!matches || matches.length === 0) return '';
  const unique = Array.from(
    new Set(matches.map((m) => m.slice(1, -1).toLowerCase()))
  ).slice(0, 4);
  return unique.join(', ');
}

function buildEffectiveDeliveryNote(req: TtsRequest): string {
  const base = req.deliveryNote?.trim() ?? '';
  const cues = extractActingCues(req.spokenText);
  if (!cues) return base;
  return base ? `${base} (cues: ${cues})` : `cues: ${cues}`;
}

/**
 * Distinct guaranteed Free premade ElevenLabs voices separated by gender & role
 * (verified via GET /v1/voices category === 'premade').
 */
function getElevenLabsVoiceId(
  speaker: SpeakerId,
  gender: 'male' | 'female',
  isCompanionNarrator = false
): string {
  const overrides: Record<SpeakerId, string | undefined> = {
    narrator: process.env.ELEVENLABS_VOICE_NARRATOR,
    mint: process.env.ELEVENLABS_VOICE_MINT,
    knight: process.env.ELEVENLABS_VOICE_KNIGHT,
    tape: process.env.ELEVENLABS_VOICE_TAPE,
  };
  const defaults: Record<SpeakerId, string> = {
    narrator: 'JBFqnCBsd6RMkjVDRZzb', // George (premade male, storyteller)
    mint: 'cgSgspJ2msm6clMCkdW9', // Jessica (premade female, expressive)
    knight: 'onwK4e9ZLuTAKqWW03F9', // Daniel (premade male, calm authoritative)
    tape: 'EXAVITQu4vr4xnSDxMaL', // Sarah (premade female, soft + cassette filter)
  };
  if (overrides[speaker]?.trim()) {
    return overrides[speaker]!.trim();
  }
  if (speaker === 'mint' || speaker === 'tape') {
    return gender === 'male' ? defaults.knight : defaults[speaker];
  }
  if (speaker === 'narrator' && isCompanionNarrator && gender === 'female') {
    return defaults.mint;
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
  voiceSettings: Record<string, number | boolean>,
  context?: { previousText?: string; nextText?: string }
): Promise<Response> {
  const body: Record<string, unknown> = {
    text,
    model_id: modelId,
    language_code: 'th',
    apply_text_normalization: 'on',
    voice_settings: voiceSettings,
  };
  const supportsRequestStitching = modelId !== 'eleven_v3';
  if (supportsRequestStitching && context?.previousText?.trim()) {
    body.previous_text = context.previousText.trim();
  }
  if (supportsRequestStitching && context?.nextText?.trim()) {
    body.next_text = context.nextText.trim();
  }

  return fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=mp3_44100_128`,
    {
      method: 'POST',
      headers: {
        'xi-api-key': apiKey,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(ELEVENLABS_TIMEOUT_MS),
      body: JSON.stringify(body),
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
  const supportsInlineAudioTags =
    modelId === 'eleven_v3' ||
    modelId.startsWith('eleven_v3') ||
    modelId.startsWith('eleven_v4');
  const inputText = normalizeThaiForTts(req.spokenText || req.text, {
    keepAudioTags: supportsInlineAudioTags,
    keepEllipsis: true,
  });

  const isCompanionNarrator = isCompanionPlayfulNarrator(req);
  const themeProfile = resolveThemeVoiceProfile(req);
  const stability =
    themeProfile.energy === 'chaotic'
      ? req.mood === 'panic'
        ? 0.25
        : 0.28
      : themeProfile.energy === 'energetic'
        ? 0.32
        : themeProfile.energy === 'warm' ||
            themeProfile.energy === 'custom' ||
            themeProfile.energy === 'slick'
          ? 0.36
          : isCompanionNarrator
            ? (ELEVENLABS_COMPANION_STABILITY_BY_MOOD[req.mood] ?? 0.34)
            : (ELEVENLABS_STABILITY_BY_MOOD[req.mood] ?? 0.45);
  const voiceSettings: Record<string, number | boolean> = {
    stability,
    similarity_boost:
      isCompanionNarrator || themeProfile.energy !== 'horror' ? 0.8 : 0.75,
  };
  if (!modelId.startsWith('eleven_v4')) {
    voiceSettings.style =
      themeProfile.energy === 'chaotic'
        ? 0.85
        : themeProfile.energy === 'energetic'
          ? 0.76
          : themeProfile.energy === 'warm' ||
              themeProfile.energy === 'custom' ||
              themeProfile.energy === 'slick'
            ? 0.62
            : isCompanionNarrator
              ? req.mood === 'calm'
                ? 0.55
                : 0.62
              : req.mood === 'calm'
                ? 0.15
                : 0.24;
  }

  const byokKey = getByokElevenLabsKey();
  let lastReason = 'elevenlabs_exhausted';

  for (let keyIdx = 0; keyIdx < availableKeys.length; keyIdx++) {
    const apiKey = availableKeys[keyIdx];
    const isByok = Boolean(byokKey && apiKey === byokKey);
    let voiceId = getElevenLabsVoiceId(req.speaker, gender, isCompanionNarrator);
    let retriedFallbackVoice = false;

    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const res = await callElevenLabsTts(
          apiKey,
          voiceId,
          modelId,
          inputText,
          voiceSettings,
          { previousText: req.previousText, nextText: req.nextText }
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
          if (!isByok) {
            markElevenLabsKeyCooldown(apiKey, 'rate_limit');
          }
          lastReason = 'elevenlabs_http_429';
          // Never immediately retry the same cooled-down key; move to next key or fall back
          break;
        }

        if (res.status === 404 && !retriedFallbackVoice) {
          const fallbackVoice = getSafeGenderFallbackVoiceId(gender);
          if (fallbackVoice !== voiceId) {
            voiceId = fallbackVoice;
            retriedFallbackVoice = true;
            continue;
          }
        }

        const errText = await res.text().catch(() => '');
        if ((res.status === 401 || res.status === 402) && !isByok) {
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

function getAvailableGeminiTtsKeys(): string[] {
  const all = getAllGeminiKeys();
  const now = Date.now();
  return all.filter((k) => (geminiTtsKeyCooldowns.get(k) ?? 0) <= now);
}

async function synthesizeWithGemini(
  req: TtsRequest,
  voiceName: string
): Promise<{ result: TtsResult | null; reason?: string }> {
  if (getGeminiKeyCount() === 0) {
    return { result: null, reason: 'missing_gemini_key' };
  }
  const byokKey = getByokGeminiKey();
  const serverInCooldown = Date.now() < geminiTtsCooldownUntil;
  if (serverInCooldown && !byokKey) {
    return { result: null, reason: 'gemini_tts_cooldown' };
  }

  const serverKeys = serverInCooldown ? [] : getAvailableGeminiTtsKeys();
  const keys = (
    byokKey
      ? [byokKey, ...serverKeys.filter((k) => k !== byokKey)]
      : serverKeys
  ).slice(0, 2);
  if (keys.length === 0) {
    return { result: null, reason: 'gemini_tts_all_keys_cooldown' };
  }

  const model = process.env.IVOICE_TTS_MODEL || 'gemini-2.5-flash-preview-tts';
  const cleanText = normalizeThaiForTts(req.text, {
    keepAudioTags: false,
    keepEllipsis: true,
  });
  const effectiveDeliveryNote = buildEffectiveDeliveryNote(req);
  const themeProfile = resolveThemeVoiceProfile(req);
  const companionHint = isCompanionPlayfulNarrator(req)
    ? ' น้ำเสียงสดใส มีชีวิตชีวา ตอบสนองไวเหมือนเพื่อนร่วมทางตัวจิ๋ว ไม่ราบเรียบ'
    : '';
  const themeHint = themeProfile.thaiStyleHint
    ? ` ${themeProfile.thaiStyleHint}`
    : '';
  const directedPrompt = `พูดภาษาไทยตามอารมณ์และจังหวะนี้ (ห้ามอ่านคำสั่งออกเสียง อ่านเฉพาะบทพูด และเว้นจังหวะตามเครื่องหมาย ... ให้ชัด${companionHint}${themeHint}):
[อารมณ์: ${req.mood} | วิธีพากย์: ${effectiveDeliveryNote}]
"${cleanText}"`;

  let serverKeysTried = 0;
  let serverRateLimitedCount = 0;

  for (let i = 0; i < keys.length; i++) {
    const apiKey = keys[i];
    const isByok = Boolean(byokKey && apiKey === byokKey);
    if (!isByok) serverKeysTried += 1;
    const abortController = new AbortController();
    const timeoutId = setTimeout(
      () => abortController.abort(),
      GEMINI_TTS_TIMEOUT_MS
    );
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
            abortSignal: abortController.signal,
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
          abortController.signal.addEventListener(
            'abort',
            () => reject(new Error('gemini_tts_timeout')),
            { once: true }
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
      if (msg === 'gemini_tts_timeout' || abortController.signal.aborted) {
        console.warn(
          `[iVoice TTS] Gemini TTS timed out after ${GEMINI_TTS_TIMEOUT_MS}ms, falling back`
        );
        return { result: null, reason: 'gemini_tts_timeout' };
      }
      if (isRateLimitError(error)) {
        if (!isByok) {
          serverRateLimitedCount += 1;
          geminiTtsKeyCooldowns.set(apiKey, Date.now() + GEMINI_TTS_COOLDOWN_MS);
        }
        console.warn(`[iVoice TTS] Gemini TTS key#${i + 1} rate-limited`);
        continue;
      }
      console.warn(`[iVoice TTS] Gemini TTS key#${i + 1} error:`, error);
      if (i < keys.length - 1) continue;
      return { result: null, reason: 'gemini_exception' };
    } finally {
      clearTimeout(timeoutId);
    }
  }

  if (serverKeysTried > 0 && serverRateLimitedCount >= serverKeysTried) {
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
  const isCompanionNarrator = isCompanionPlayfulNarrator(req);
  const themeProfile = resolveThemeVoiceProfile(req);
  const moodGuide: Record<MoodType, string> = isCompanionNarrator
    ? {
        whisper:
          'Whisper excitedly and nervously in Thai like a lively tiny companion peeking ahead.',
        panic:
          'Speak fast and expressively in Thai with playful panic and high vocal energy.',
        tense:
          'Speak briskly and expressively in Thai like an alert, jittery companion.',
        eerie:
          'Speak in Thai with animated curiosity and a nervous shiver, never flat.',
        revelation:
          'Speak in Thai with bright, animated surprise and expressive pitch.',
        calm: 'Speak warmly, brightly, and playfully in Thai like an energetic companion.',
      }
    : themeProfile.energy !== 'horror'
      ? {
          whisper:
            'Speak softly and mischievously in Thai as if sharing a secret or plotting a prank.',
          panic:
            'Speak fast, loud, and hilariously dramatic in Thai with high comedic or action energy.',
          tense:
            'Speak briskly and intensely in Thai with lively dramatic energy.',
          eerie:
            'Speak in Thai with playful suspense or dramatic curiosity, never dull.',
          revelation:
            'Speak in Thai with huge animated surprise and expressive pitch.',
          calm: 'Speak brightly, naturally, and expressively in Thai.',
        }
      : {
          whisper:
            'Whisper softly in Thai with an eerie, trembling horror tone. Pause clearly on commas.',
          panic:
            'Speak urgently in Thai with a shaken, breathless, terrified voice.',
          tense: 'Speak in Thai with a low, guarded, suspenseful voice.',
          eerie:
            'Speak slowly in Thai with a calm yet unsettling, haunting tone.',
          revelation: 'Speak in Thai with quiet shock and heavy realization.',
          calm: 'Speak naturally in Thai with a steady, grounded storytelling tone.',
        };
  const note = buildEffectiveDeliveryNote(req);
  const parts = [moodGuide[req.mood], themeProfile.enStyleHint, note ? `Direction: ${note}` : ''].filter(Boolean);
  return parts.join(' ');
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
  const input = normalizeThaiForTts(req.text, { keepAudioTags: false });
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
  mood: MoodType,
  isCompanionNarrator = false,
  energy: ThemeVoiceEnergy = 'horror'
): { rate: string; pitch: string } {
  if (isCompanionNarrator) {
    if (mood === 'whisper') return { rate: '-4%', pitch: '+2Hz' };
    if (mood === 'panic') return { rate: '+12%', pitch: '+9Hz' };
    if (mood === 'tense') return { rate: '+6%', pitch: '+6Hz' };
    if (mood === 'eerie') return { rate: '+0%', pitch: '+4Hz' };
    return { rate: '+5%', pitch: '+5Hz' };
  }

  if (energy === 'chaotic') {
    return {
      rate: mood === 'panic' ? '+16%' : '+10%',
      pitch: mood === 'panic' ? '+10Hz' : '+6Hz',
    };
  }
  if (energy === 'energetic') {
    return {
      rate: mood === 'panic' ? '+12%' : '+6%',
      pitch: '+5Hz',
    };
  }
  if (energy === 'warm' || energy === 'custom') {
    return { rate: '+3%', pitch: '+3Hz' };
  }
  if (energy === 'slick') {
    return { rate: '+4%', pitch: '+0Hz' };
  }

  if (gender === 'female') {
    if (mood === 'whisper') return { rate: '-5%', pitch: '-1Hz' };
    if (mood === 'panic') return { rate: '+8%', pitch: '+6Hz' };
    if (mood === 'tense') return { rate: '+1%', pitch: '+2Hz' };
    if (mood === 'eerie' || speaker === 'tape') {
      return { rate: '-6%', pitch: '-2Hz' };
    }
    return { rate: '-3%', pitch: '+0Hz' };
  }

  if (speaker === 'narrator') {
    if (mood === 'whisper') return { rate: '-6%', pitch: '-2Hz' };
    if (mood === 'panic') return { rate: '+2%', pitch: '-2Hz' };
    if (mood === 'tense') return { rate: '-3%', pitch: '-2Hz' };
    return { rate: '-4%', pitch: '-2Hz' };
  }

  if (mood === 'panic') return { rate: '+9%', pitch: '+5Hz' };
  if (mood === 'tense') return { rate: '+2%', pitch: '+3Hz' };
  if (mood === 'whisper') return { rate: '-5%', pitch: '-1Hz' };
  return { rate: '-2%', pitch: '+1Hz' };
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
  const themeProfile = resolveThemeVoiceProfile(req);
  const prosody = getNeuralProsody(
    req.speaker,
    gender,
    req.mood,
    isCompanionPlayfulNarrator(req),
    themeProfile.energy
  );
  const cleanText = normalizeThaiForTts(req.text, { keepAudioTags: false });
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
      }, EDGE_TTS_TIMEOUT_MS);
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

function resolveVoiceStudioEndpoint(rawBaseUrl: string): string {
  const trimmed = rawBaseUrl.trim().replace(/\/+$/, '');
  if (trimmed.endsWith('/audio/speech')) return trimmed;
  if (trimmed.endsWith('/v1')) return `${trimmed}/audio/speech`;
  return `${trimmed}/v1/audio/speech`;
}

function resolveVoiceStudioSpeaker(req: TtsRequest): string {
  if (req.speaker === 'narrator' && isCompanionPlayfulNarrator(req)) {
    const paimon = process.env.VOICESTUDIO_VOICE_PAIMON?.trim();
    if (paimon) return paimon;
  }
  const envMap: Record<SpeakerId, string | undefined> = {
    narrator: process.env.VOICESTUDIO_VOICE_NARRATOR,
    mint: process.env.VOICESTUDIO_VOICE_MINT,
    knight: process.env.VOICESTUDIO_VOICE_KNIGHT,
    tape: process.env.VOICESTUDIO_VOICE_TAPE,
  };
  return envMap[req.speaker]?.trim() || 'default';
}

function resolveVoiceStudioSpeed(req: TtsRequest): number {
  const baseByMood: Record<MoodType, number> = {
    panic: 1.12,
    tense: 1.05,
    whisper: 0.9,
    eerie: 0.94,
    revelation: 0.98,
    calm: 1.0,
  };
  const base = baseByMood[req.mood] ?? 1.0;
  const companionBump = isCompanionPlayfulNarrator(req) ? 0.04 : 0;
  const energy = resolveThemeVoiceProfile(req).energy;
  const themeBump = energy === 'chaotic' ? 0.08 : energy === 'energetic' ? 0.05 : 0;
  return Number(
    Math.min(1.25, Math.max(0.8, base + companionBump + themeBump)).toFixed(2)
  );
}

async function synthesizeWithVoiceStudio(
  req: TtsRequest,
  gender: 'male' | 'female',
  rawBaseUrl: string
): Promise<{ result: TtsResult | null; reason?: string }> {
  const endpoint = resolveVoiceStudioEndpoint(rawBaseUrl);
  const model = process.env.VOICESTUDIO_MODEL?.trim() || 'omnivoice';
  const input = normalizeThaiForTts(req.text, {
    keepAudioTags: false,
    keepEllipsis: true,
  });
  const deliveryNote = buildEffectiveDeliveryNote(req);
  const voice = resolveVoiceStudioSpeaker(req);
  const speed = resolveVoiceStudioSpeed(req);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const apiKey = process.env.VOICESTUDIO_API_KEY?.trim();
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      signal: AbortSignal.timeout(getLocalTtsTimeoutMs()),
      body: JSON.stringify({
        model,
        voice,
        speaker: req.speaker,
        gender,
        mood: req.mood,
        input,
        language: 'th',
        response_format: 'wav',
        speed,
        ...(deliveryNote ? { instructions: deliveryNote } : {}),
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.warn(
        `[iVoice TTS] VoiceStudio HTTP ${res.status}: ${errText.slice(0, 200)}`
      );
      if (res.status >= 500) {
        localTtsCooldownUntil = Date.now() + LOCAL_TTS_COOLDOWN_MS;
      }
      return { result: null, reason: `voicestudio_http_${res.status}` };
    }

    const contentType = res.headers.get('content-type')?.toLowerCase() ?? '';
    if (contentType.includes('application/json')) {
      const data = (await res.json()) as {
        audioBase64?: string;
        mimeType?: string;
      };
      if (!data.audioBase64) {
        return { result: null, reason: 'voicestudio_empty_audio' };
      }
      return {
        result: {
          audioBase64: data.audioBase64,
          mimeType: data.mimeType || 'audio/wav',
          provider: 'local',
        },
      };
    }

    if (!contentType.startsWith('audio/')) {
      return { result: null, reason: 'voicestudio_invalid_content_type' };
    }

    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0) {
      return { result: null, reason: 'voicestudio_empty_audio' };
    }

    const mimeType = contentType.split(';')[0] || 'audio/wav';
    return {
      result: {
        audioBase64: buf.toString('base64'),
        mimeType,
        provider: 'local',
      },
    };
  } catch (error) {
    localTtsCooldownUntil = Date.now() + LOCAL_TTS_COOLDOWN_MS;
    console.warn('[iVoice TTS] VoiceStudio unavailable, falling back:', error);
    return { result: null, reason: 'voicestudio_unavailable' };
  }
}

async function synthesizeWithLocalTts(
  req: TtsRequest,
  gender: 'male' | 'female'
): Promise<{ result: TtsResult | null; reason?: string }> {
  const voiceStudioUrl = process.env.VOICESTUDIO_BASE_URL?.trim();
  const baseUrl = process.env.IVOICE_LOCAL_TTS_URL?.trim().replace(/\/+$/, '');
  if (!voiceStudioUrl && !baseUrl) {
    return { result: null, reason: 'missing_local_tts_url' };
  }
  if (Date.now() < localTtsCooldownUntil) {
    return { result: null, reason: 'local_tts_cooldown' };
  }

  if (voiceStudioUrl) {
    return synthesizeWithVoiceStudio(req, gender, voiceStudioUrl);
  }

  const text = normalizeThaiForTts(req.text, {
    keepAudioTags: false,
    keepEllipsis: true,
  });
  const deliveryNote = buildEffectiveDeliveryNote(req);

  try {
    const res = await fetch(`${baseUrl}/synthesize`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(getLocalTtsTimeoutMs()),
      body: JSON.stringify({
        text,
        spokenText: req.spokenText,
        speaker: req.speaker,
        gender,
        mood: req.mood,
        deliveryNote,
        storyId: req.storyId,
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.warn(
        `[iVoice TTS] Local TTS HTTP ${res.status}: ${errText.slice(0, 200)}`
      );
      if (res.status >= 500) {
        localTtsCooldownUntil = Date.now() + LOCAL_TTS_COOLDOWN_MS;
      }
      return { result: null, reason: `local_http_${res.status}` };
    }

    const contentType = res.headers.get('content-type')?.toLowerCase() ?? '';
    if (contentType.includes('application/json')) {
      const data = (await res.json()) as {
        audioBase64?: string;
        mimeType?: string;
      };
      if (!data.audioBase64) {
        return { result: null, reason: 'local_empty_audio' };
      }
      return {
        result: {
          audioBase64: data.audioBase64,
          mimeType: data.mimeType || 'audio/wav',
          provider: 'local',
        },
      };
    }

    if (!contentType.startsWith('audio/')) {
      return { result: null, reason: 'local_invalid_content_type' };
    }

    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0) {
      return { result: null, reason: 'local_empty_audio' };
    }

    const mimeType = contentType.split(';')[0] || 'audio/wav';
    return {
      result: {
        audioBase64: buf.toString('base64'),
        mimeType,
        provider: 'local',
      },
    };
  } catch (error) {
    localTtsCooldownUntil = Date.now() + LOCAL_TTS_COOLDOWN_MS;
    console.warn('[iVoice TTS] Local TTS unavailable, falling back:', error);
    return { result: null, reason: 'local_unavailable' };
  }
}

async function synthesizeWithEdgeTts(
  req: TtsRequest,
  gender: 'male' | 'female'
): Promise<{ result: TtsResult | null; reason?: string }> {
  const voice =
    gender === 'female' ? 'th-TH-PremwadeeNeural' : 'th-TH-NiwatNeural';
  const themeProfile = resolveThemeVoiceProfile(req);
  const prosody = getNeuralProsody(
    req.speaker,
    gender,
    req.mood,
    isCompanionPlayfulNarrator(req),
    themeProfile.energy
  );
  // PremwadeeNeural drops WS on long Thai utterances; <=70-char chunks + 3 retries keep it stable.
  const chunks =
    gender === 'female'
      ? splitThaiForGtts(req.text, 70)
      : [normalizeThaiForTts(req.text, { keepAudioTags: false })].filter(Boolean);

  if (chunks.length === 0) {
    return { result: null, reason: 'edge_empty_text' };
  }

  try {
    const audioBuffers: Buffer[] = [];
    for (const chunk of chunks) {
      let chunkBuf: Buffer | null = null;
      const maxAttempts = gender === 'female' ? 3 : 2;
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        try {
          const buf = await synthesizeEdgeChunk(voice, chunk, prosody);
          if (buf.length > 0) {
            chunkBuf = buf;
            break;
          }
        } catch (err) {
          if (attempt === maxAttempts - 1) throw err;
          await new Promise((r) => setTimeout(r, 350));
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
        signal: AbortSignal.timeout(GTTS_TIMEOUT_MS),
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        },
      });
      if (!res.ok) {
        return { result: null, reason: `gtts_http_${res.status}` };
      }
      const contentType = res.headers.get('content-type')?.toLowerCase() ?? '';
      if (!contentType.startsWith('audio/')) {
        return { result: null, reason: 'gtts_invalid_content_type' };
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
  fallbackReasons?: string[];
}): void {
  console.info(JSON.stringify({ event: 'tts.synthesize', ...payload }));
}

type ProviderStep = {
  name: Exclude<VoiceProviderType, 'browser'>;
  run: () => Promise<{ result: TtsResult | null; reason?: string }>;
};

export interface TtsByokOptions {
  byokElevenLabsKey?: string;
  byokGeminiKey?: string;
}

/**
 * Provider-agnostic speech synthesis with L1 RAM + L2 Vercel Blob cache,
 * server-side singleflight deduplication, Smart Routing, ElevenLabs multi-key failover,
 * and expressive Thai fallbacks:
 *   Female / Tape lines: ElevenLabs -> Gemini -> OpenAI -> Azure -> Edge (M/F) -> gTTS
 *   Male narration (balanced): Gemini -> OpenAI -> Azure -> ElevenLabs -> Edge (M/F) -> gTTS
 */
export async function synthesizeSpeech(
  req: TtsRequest,
  opts?: TtsByokOptions
): Promise<TtsResult | null> {
  if (opts?.byokElevenLabsKey || opts?.byokGeminiKey) {
    return runWithByokElevenLabsKey(opts.byokElevenLabsKey, () =>
      runWithByokGeminiKey(opts.byokGeminiKey, () => synthesizeSpeechCore(req))
    );
  }
  return synthesizeSpeechCore(req);
}

async function synthesizeSpeechCore(req: TtsRequest): Promise<TtsResult | null> {
  const startedAt = Date.now();
  const routingMode = getTtsRoutingMode();
  const voiceStudioPriority = getVoiceStudioPriority();
  const { gender, voiceName } = resolveCastMetadata(req);
  const localEnabled = isLocalTtsConfigured() && routingMode !== 'cloud_only';
  const useLocalFirst = localEnabled && voiceStudioPriority === 'primary';
  const useLocalFallback = localEnabled && voiceStudioPriority === 'fallback';
  const prioritizeElevenLabs = shouldPrioritizeElevenLabs(
    req,
    gender,
    routingMode
  );
  const providerTier = useLocalFirst
    ? 'local_primary'
    : prioritizeElevenLabs
      ? 'elevenlabs_primary'
      : 'tier2_primary';
  const cacheKey = req.staticCacheKey
    ? `${providerTier}:${req.staticCacheKey}`
    : getTtsCacheKey(req, voiceName, gender, providerTier);

  // Fast-path singleflight check before async L2 cache lookup (e.g. turn pre-warm already running)
  const earlyInFlight = inFlightTts.get(cacheKey);
  if (earlyInFlight) {
    return earlyInFlight;
  }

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

  // Re-check singleflight after cache await to collapse concurrent identical requests
  const existingInFlight = inFlightTts.get(cacheKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const runPipeline = async (): Promise<TtsResult | null> => {
    const localStep: ProviderStep = {
      name: 'local',
      run: () => synthesizeWithLocalTts(req, gender),
    };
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

    const preferFreeWithoutByok =
      Boolean(req.preferFreeTts) &&
      !getByokElevenLabsKey() &&
      routingMode !== 'elevenlabs_first';
    const cloudPipeline: ProviderStep[] = preferFreeWithoutByok
      ? [...freeSteps]
      : prioritizeElevenLabs
        ? useLocalFallback
          ? [elevenStep, localStep, ...tier2Steps, ...freeSteps]
          : [elevenStep, ...tier2Steps, ...freeSteps]
        : useLocalFallback
          ? [...tier2Steps, elevenStep, localStep, ...freeSteps]
          : [...tier2Steps, elevenStep, ...freeSteps];
    const pipeline: ProviderStep[] = useLocalFirst
      ? [localStep, ...cloudPipeline]
      : localEnabled && preferFreeWithoutByok
        ? [localStep, ...cloudPipeline]
        : cloudPipeline;

    const failedReasons: string[] = [];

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
          fallbackReason:
            failedReasons.length > 0 ? failedReasons.join(',') : undefined,
          fallbackReasons: failedReasons.length > 0 ? failedReasons : undefined,
        });
        return attempt.result;
      }
      if (attempt.reason) {
        failedReasons.push(attempt.reason);
      }
    }

    logTtsTelemetry({
      storyId: req.storyId,
      speaker: req.speaker,
      provider: 'browser',
      cacheLayer: 'miss',
      routingMode,
      latencyMs: Date.now() - startedAt,
      fallbackReason:
        failedReasons.length > 0 ? failedReasons.join(',') : undefined,
      fallbackReasons: failedReasons.length > 0 ? failedReasons : undefined,
    });
    return null;
  };

  const promise = runPipeline().finally(() => {
    inFlightTts.delete(cacheKey);
  });
  inFlightTts.set(cacheKey, promise);
  return promise;
}

/**
 * Non-blocking, detached pre-warm for a single narration segment (e.g. segment 0
 * extracted mid-stream from Gemini Director before the full JSON finishes).
 * Shares the server-side singleflight map (`inFlightTts`) so when the client
 * immediately calls `/api/voice/tts` for segment 0, it joins the in-flight
 * synthesis with zero duplicate provider burn and zero delay to `/api/story/turn`.
 */
export function prewarmSegmentTts(
  blueprint: StoryBlueprint,
  segment: NarrationSegment | undefined,
  opts?: TtsByokOptions,
  nextText?: string
): void {
  try {
    if (!segment || !segment.text?.trim() || segment.audioUrl) {
      return;
    }

    const hasServerOrByokProvider =
      isLocalTtsConfigured() ||
      getElevenLabsKeyCount() > 0 ||
      getGeminiKeyCount() > 0 ||
      isOpenAiTtsConfigured() ||
      isAzureTtsConfigured() ||
      Boolean(opts?.byokElevenLabsKey?.trim()) ||
      Boolean(opts?.byokGeminiKey?.trim());
    if (!hasServerOrByokProvider) {
      return;
    }

    const castMember = blueprint.cast?.[segment.speaker];
    const req: TtsRequest = {
      storyId: blueprint.id,
      theme: blueprint.theme,
      customTheme: blueprint.customTheme,
      speaker: segment.speaker,
      mood: segment.mood,
      deliveryNote: segment.deliveryNote ?? '',
      text: segment.text,
      spokenText: segment.spokenText,
      voiceName: castMember?.voiceName,
      gender: castMember?.gender,
      nextText,
    };

    void synthesizeSpeech(req, opts).catch(() => {});
  } catch {
    // Strictly best-effort: never throw or delay the story turn response
  }
}

/**
 * Non-blocking, detached pre-warm for the first narration segment of a newly generated turn.
 */
export function prewarmFirstSegmentTts(
  blueprint: StoryBlueprint,
  turn: DirectorTurnResponse,
  opts?: TtsByokOptions
): void {
  prewarmSegmentTts(blueprint, turn.segments?.[0], opts, turn.segments?.[1]?.text);
}

/**
 * Computes a deterministic cache key for a static clip and triggers a best-effort
 * non-blocking pre-warm using the Local GPU / Edge TTS free-first path.
 */
export function prewarmStaticClip(
  params: {
    kind: StaticTtsClipKind;
    storyId: string;
    targetId: string;
    text: string;
    speaker?: SpeakerId;
    mood?: MoodType;
    deliveryNote?: string;
    voiceName?: string;
    gender?: 'male' | 'female';
  },
  opts?: TtsByokOptions
): string {
  const staticCacheKey = getStaticTtsCacheKey({
    kind: params.kind,
    storyId: params.storyId,
    targetId: params.targetId,
    speaker: params.speaker,
    text: params.text,
  });

  try {
    const trimmed = params.text.trim();
    if (!trimmed) return staticCacheKey;

    const hasProvider =
      isLocalTtsConfigured() ||
      Boolean(opts?.byokElevenLabsKey?.trim()) ||
      Boolean(opts?.byokGeminiKey?.trim());
    if (!hasProvider) {
      return staticCacheKey;
    }

    void synthesizeSpeech(
      {
        storyId: params.storyId,
        speaker: params.speaker ?? 'narrator',
        mood: params.mood ?? 'tense',
        deliveryNote: params.deliveryNote ?? 'กระชับ ชัดเจน',
        text: trimmed,
        voiceName: params.voiceName,
        gender: params.gender,
        staticCacheKey,
        preferFreeTts: true,
      },
      opts
    ).catch(() => {});
  } catch {
    // Strictly best-effort: never throw during static clip pre-warm
  }

  return staticCacheKey;
}
