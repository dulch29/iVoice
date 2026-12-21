'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Check,
  Code2,
  Copy,
  Download,
  KeyRound,
  Lock,
  LockOpen,
  Play,
  Plus,
  Send,
  Sparkles,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  type HostContext,
  type SdkGameEvent,
  parseCartridgeJson,
  serializeCartridgeJson,
} from '@/lib/sdk/protocol';
import {
  getStoredPasscode,
  setStoredPasscode,
} from '@/lib/security/client-auth';
import { copyText } from '@/lib/share';
import type {
  DirectorTurnResponse,
  GameState,
  MoodType,
  SpeakerId,
  StoryBlueprint,
  StoryTheme,
} from '@/stories/types';

interface StoryCatalogItem {
  id: string;
  title: string;
  subtitle: string;
  theme: string;
  goal: string;
  deadline: string;
  endingsCount: number;
}

interface EventLogEntry {
  id: string;
  time: string;
  event: SdkGameEvent;
}

type EngineTab = 'unity' | 'roblox' | 'web' | 'bot';

const ENGINE_TABS: Array<{ id: EngineTab; label: string }> = [
  { id: 'unity', label: 'Unity (C#)' },
  { id: 'roblox', label: 'Roblox (Luau)' },
  { id: 'web', label: 'Web / JS' },
  { id: 'bot', label: 'Discord / LINE Bot' },
];

const SPEAKER_OPTIONS: Array<{ id: SpeakerId; label: string }> = [
  { id: 'narrator', label: 'Narrator (ผู้เล่า)' },
  { id: 'mint', label: 'Mint / Companion' },
  { id: 'knight', label: 'Knight (ตัวละครชาย)' },
  { id: 'tape', label: 'Tape (เทปหลอน)' },
];

const MOOD_OPTIONS: Array<{ id: MoodType; label: string }> = [
  { id: 'tense', label: 'tense (ตึงเครียด)' },
  { id: 'eerie', label: 'eerie (หลอน)' },
  { id: 'panic', label: 'panic (ตื่นตระหนก)' },
  { id: 'whisper', label: 'whisper (กระซิบ)' },
  { id: 'revelation', label: 'revelation (เฉลยปม)' },
  { id: 'calm', label: 'calm (สงบ)' },
];

const CUSTOM_THEME_OPTIONS: Array<{ id: StoryTheme; label: string }> = [
  { id: 'sci-fi-cyberpunk', label: 'Sci-Fi / Cyberpunk' },
  { id: 'fantasy-isekai', label: 'Fantasy / Isekai' },
  { id: 'mystery', label: 'Mystery (สืบสวน)' },
  { id: 'classic-horror', label: 'Classic Horror' },
  { id: 'action-shonen', label: 'Action / Shonen' },
  { id: 'panic-comedy', label: 'Panic Comedy' },
  { id: 'social-thriller', label: 'Social Thriller' },
  { id: 'romcom-drama', label: 'Romcom / Drama' },
];

function buildEngineSnippet(
  tab: EngineTab,
  origin: string,
  storyId: string
): string {
  const base = origin || 'https://ivoice-pi.vercel.app';
  switch (tab) {
    case 'unity':
      return `// Unity C# (UnityWebRequest) — AI Storytelling + Thai Voice Generation
IEnumerator StartAndSpeak() {
    // 1. Start story session (or generate customBlueprint via POST /api/v1/stories/generate)
    var json = "{\\"storyId\\":\\"${storyId}\\",\\"hostContext\\":{\\"playerName\\":\\"Alex\\",\\"items\\":[\\"คีย์การ์ดลับ\\"]}}";
    using var req = new UnityWebRequest("${base}/api/v1/sessions/start", "POST");
    req.uploadHandler = new UploadHandlerRaw(System.Text.Encoding.UTF8.GetBytes(json));
    req.downloadHandler = new DownloadHandlerBuffer();
    req.SetRequestHeader("Content-Type", "application/json");
    req.SetRequestHeader("x-ivoice-code", "404TEST");
    yield return req.SendWebRequest();
    Debug.Log(req.downloadHandler.text); // state, turn.segments, events[] (LOCATION_CHANGED, MAP_NODE_DISCOVERED, ENDED)

    // 2. Generate Thai voice audio from dialogue
    var ttsJson = "{\\"storyId\\":\\"${storyId}\\",\\"speaker\\":\\"mint\\",\\"mood\\":\\"tense\\",\\"text\\":\\"ข้างหน้ามีรอยลากเข้าไปในบ้าน!\\"}";
    using var tts = new UnityWebRequest("${base}/api/v1/tts", "POST");
    tts.uploadHandler = new UploadHandlerRaw(System.Text.Encoding.UTF8.GetBytes(ttsJson));
    tts.downloadHandler = new DownloadHandlerBuffer();
    tts.SetRequestHeader("Content-Type", "application/json");
    tts.SetRequestHeader("x-ivoice-code", "404TEST");
    yield return tts.SendWebRequest();
    // Play audioBase64 via AudioClip
}`;
    case 'roblox':
      return `-- Roblox Server Script (HttpService) — AI Storytelling + Voice Generation
local HttpService = game:GetService("HttpService")
local headers = { ["Content-Type"] = "application/json", ["x-ivoice-code"] = "404TEST" }

-- 1. Start story session (or pass customBlueprint from POST /api/v1/stories/generate)
local res = HttpService:RequestAsync({
    Url = "${base}/api/v1/sessions/start",
    Method = "POST",
    Headers = headers,
    Body = HttpService:JSONEncode({
        storyId = "${storyId}",
        hostContext = { playerName = "Alex", items = { "คีย์การ์ดลับ" } }
    })
})
local data = HttpService:JSONDecode(res.Body)
-- Hook events: CLUE_FOUND, LOCATION_CHANGED, MAP_NODE_DISCOVERED, FRAME_CHANGED, CRISIS_TRIGGERED, ENDED

-- 2. Generate Thai TTS voice line
local ttsRes = HttpService:RequestAsync({
    Url = "${base}/api/v1/tts",
    Method = "POST",
    Headers = headers,
    Body = HttpService:JSONEncode({
        storyId = "${storyId}",
        speaker = "mint",
        mood = "tense",
        text = "ข้างหน้ามีรอยลากเข้าไปในบ้าน!"
    })
})
-- ttsRes.Body -> { audioBase64, mimeType, provider }`;
    case 'web':
      return `// Web / Phaser / Three.js / React — AI Storytelling + Voice Generation API
const headers = { "Content-Type": "application/json", "x-ivoice-code": "404TEST" };

// 1. Optional: Generate Custom Story on the fly (any theme/world)
// const { blueprint } = await fetch("${base}/api/v1/stories/generate", {
//   method: "POST", headers,
//   body: JSON.stringify({ prompt: "ยานร้างอวกาศที่ AI โกหกเรื่องออกซิเจน", theme: "sci-fi-cyberpunk" }),
// }).then((r) => r.json());

// 2. Start session & send player action (pass customBlueprint instead of storyId if custom)
const startRes = await fetch("${base}/api/v1/sessions/start", {
  method: "POST",
  headers,
  body: JSON.stringify({
    storyId: "${storyId}",
    hostContext: { playerName: "Alex", items: ["คีย์การ์ดลับ"] },
  }),
}).then((r) => r.json());

const turnRes = await fetch("${base}/api/v1/sessions/turn", {
  method: "POST",
  headers,
  body: JSON.stringify({
    storyId: "${storyId}",
    state: startRes.state,
    playerInput: "อ้อมไปดูหลังบ้านแทน",
  }),
}).then((r) => r.json());

for (const ev of turnRes.events) {
  if (ev.type === "LOCATION_CHANGED") movePlayerTo(ev.nodeId ?? ev.location);
  if (ev.type === "MAP_NODE_DISCOVERED") revealMapNode(ev.nodeId, ev.label);
  if (ev.type === "CLUE_FOUND") unlockDoorInMyGame();
  if (ev.type === "ENDED") giveEndingReward(ev.endingId, ev.endingTier);
}

// 2. Generate Thai voice audio
const voice = await fetch("${base}/api/v1/tts", {
  method: "POST",
  headers,
  body: JSON.stringify({
    storyId: "${storyId}",
    speaker: turnRes.turn.segments[0].speaker,
    mood: turnRes.turn.segments[0].mood,
    text: turnRes.turn.segments[0].text,
  }),
}).then((r) => r.json());`;
    case 'bot':
      return `// Discord / LINE Bot (Node.js) — Stateless Story Turn + Custom Story + Voice Reply
async function handleUserMessage(sessionState, userText) {
  const headers = { "Content-Type": "application/json", "x-ivoice-code": "404TEST" };
  const turnRes = await fetch("${base}/api/v1/sessions/turn", {
    method: "POST",
    headers,
    body: JSON.stringify({
      storyId: "${storyId}",
      state: sessionState,
      playerInput: userText,
      playerNames: ["Alex", "Mint"], // supports up to 12 players
    }),
  });
  const data = await turnRes.json();

  // Optional: Generate Thai voice clip for voice channel / LINE audio message
  const tts = await fetch("${base}/api/v1/tts", {
    method: "POST",
    headers,
    body: JSON.stringify({
      storyId: "${storyId}",
      speaker: data.turn.segments[0]?.speaker ?? "narrator",
      mood: data.turn.segments[0]?.mood ?? "tense",
      text: data.turn.segments[0]?.text ?? "",
    }),
  }).then((r) => r.json());
  return { ...data, audioBase64: tts.audioBase64, provider: tts.provider };
}`;
  }
}

export function SdkPlayground() {
  const [stories, setStories] = useState<StoryCatalogItem[]>([]);
  const [selectedStoryId, setSelectedStoryId] = useState('rubber-plantation');
  const [playerName, setPlayerName] = useState('Alex');
  const [passcode, setPasscode] = useState(() => getStoredPasscode());
  const [origin, setOrigin] = useState('https://ivoice-pi.vercel.app');

  const [sessionState, setSessionState] = useState<GameState | null>(null);
  const [currentTurn, setCurrentTurn] = useState<DirectorTurnResponse | null>(
    null
  );
  const [pendingHostItems, setPendingHostItems] = useState<string[]>([]);
  const [customAction, setCustomAction] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [autoPlayVoice, setAutoPlayVoice] = useState(false);
  const [lastTtsProvider, setLastTtsProvider] = useState<string | null>(null);
  const [apiError, setApiError] = useState('');

  // Custom Story Cartridge Generator / Import
  const [customBlueprint, setCustomBlueprint] = useState<StoryBlueprint | null>(
    null
  );
  const [showCustomBuilder, setShowCustomBuilder] = useState(false);
  const [customPrompt, setCustomPrompt] = useState(
    'เกม RPG อวกาศ หลุดเข้ามาในยานร้างที่ AI ควบคุมกำลังโกหกเรื่องออกซิเจน'
  );
  const [customTheme, setCustomTheme] =
    useState<StoryTheme>('sci-fi-cyberpunk');
  const [isGeneratingStory, setIsGeneratingStory] = useState(false);
  const [customStoryNotice, setCustomStoryNotice] = useState('');
  const importFileRef = useRef<HTMLInputElement | null>(null);

  // Standalone Voice Generation Tester (/api/v1/tts)
  const [ttsSampleText, setTtsSampleText] = useState(
    'หยุดก่อน... ข้างในบ้านหลังนั้นมีไฟสีแดงติดอยู่ทั้งที่ไม่มีคนอยู่เลย'
  );
  const [ttsSpeaker, setTtsSpeaker] = useState<SpeakerId>('mint');
  const [ttsMood, setTtsMood] = useState<MoodType>('tense');
  const [ttsStatus, setTtsStatus] = useState<string>('');
  const [isTestingTts, setIsTestingTts] = useState(false);

  // Simulated external host game state (driven purely by /api/v1 events[])
  const [hostDoorUnlocked, setHostDoorUnlocked] = useState(false);
  const [hostSyncedClues, setHostSyncedClues] = useState<string[]>([]);
  const [eventLog, setEventLog] = useState<EventLogEntry[]>([]);
  const [lastPayload, setLastPayload] = useState<string>(
    '// กด “เริ่มเซสชัน” เพื่อดู JSON Response จริงจาก /api/v1/sessions/start'
  );

  const [activeTab, setActiveTab] = useState<EngineTab>('unity');
  const [copiedCode, setCopiedCode] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    let active = true;
    void fetch('/api/v1/stories')
      .then((res) => res.json())
      .then((data: { stories?: StoryCatalogItem[] }) => {
        if (!active) return;
        setOrigin(window.location.origin);
        if (Array.isArray(data.stories) && data.stories.length > 0) {
          setStories(data.stories);
          const hasFlagship = data.stories.some(
            (s) => s.id === 'rubber-plantation'
          );
          setSelectedStoryId(
            hasFlagship ? 'rubber-plantation' : data.stories[0].id
          );
        }
      })
      .catch(() => {
        // ignore catalog load failure
      });
    return () => {
      active = false;
    };
  }, []);

  const buildHeaders = useCallback(() => {
    const trimmed = passcode.trim();
    if (trimmed) setStoredPasscode(trimmed);
    return {
      'Content-Type': 'application/json',
      ...(trimmed ? { 'x-ivoice-code': encodeURIComponent(trimmed) } : {}),
    };
  }, [passcode]);

  const appendEvents = useCallback((events: SdkGameEvent[]) => {
    if (events.length === 0) return;
    const now = new Date().toLocaleTimeString('th-TH', {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    setEventLog((prev) => [
      ...events.map((event, idx) => ({
        id: `${Date.now()}-${idx}-${event.type}`,
        time: now,
        event,
      })),
      ...prev,
    ].slice(0, 20));

    for (const ev of events) {
      if (ev.type === 'CLUE_FOUND') {
        setHostSyncedClues((prev) =>
          prev.includes(ev.clue) ? prev : [...prev, ev.clue]
        );
        setHostDoorUnlocked(true);
      }
      if (
        ev.type === 'WORLD_CHANGED' &&
        ev.field === 'doorState' &&
        ev.value === 'forced_open'
      ) {
        setHostDoorUnlocked(true);
      }
      if (
        ev.type === 'ENDED' &&
        (ev.endingTier === 'true' || ev.endingTier === 'survival')
      ) {
        setHostDoorUnlocked(true);
      }
    }
  }, []);

  const handleStartSession = async () => {
    setIsLoading(true);
    setApiError('');
    setHostDoorUnlocked(false);
    setHostSyncedClues([]);
    setEventLog([]);

    const hostContext: HostContext = {
      playerName: playerName.trim() || 'Alex',
      ...(pendingHostItems.length > 0 ? { items: pendingHostItems } : {}),
      flags: { hostEngine: 'simulator', doorLocked: true },
    };

    try {
      const res = await fetch('/api/v1/sessions/start', {
        method: 'POST',
        headers: buildHeaders(),
        body: JSON.stringify(
          customBlueprint
            ? {
                storyId: customBlueprint.id,
                customBlueprint,
                hostContext,
              }
            : {
                storyId: selectedStoryId,
                hostContext,
              }
        ),
      });
      const data = (await res.json()) as {
        state?: GameState;
        turn?: DirectorTurnResponse;
        events?: SdkGameEvent[];
        error?: { message?: string } | string;
      };
      setLastPayload(JSON.stringify(data, null, 2));

      if (!res.ok || !data.state || !data.turn) {
        const msg =
          typeof data.error === 'string'
            ? data.error
            : data.error?.message ||
              (res.status === 401
                ? 'ต้องใส่รหัสผ่าน (เช่น 404TEST) ในช่อง Passcode ด้านบนก่อนเริ่มเซสชัน'
                : 'ไม่สามารถเริ่มเซสชันได้');
        setApiError(msg);
        setIsLoading(false);
        return;
      }

      setSessionState(data.state);
      setCurrentTurn(data.turn);
      setPendingHostItems([]);
      appendEvents(data.events ?? []);
      if (autoPlayVoice && data.turn.segments[0]) {
        void handlePlaySegmentVoice(data.turn.segments[0], data.state.storyId);
      }
    } catch {
      setApiError('เชื่อมต่อ /api/v1/sessions/start ไม่สำเร็จ');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSendTurn = async (text: string, choiceIndex?: number) => {
    const trimmed = text.trim();
    if (!trimmed || !sessionState || isLoading) return;

    setIsLoading(true);
    setApiError('');

    const hostContext: HostContext | undefined =
      pendingHostItems.length > 0
        ? {
            playerName: playerName.trim() || 'Alex',
            items: pendingHostItems,
            note: `ได้รับไอเทมใหม่จากเกมหลัก: ${pendingHostItems.join(', ')}`,
          }
        : undefined;

    try {
      const res = await fetch('/api/v1/sessions/turn', {
        method: 'POST',
        headers: buildHeaders(),
        body: JSON.stringify({
          storyId: sessionState.storyId,
          state: sessionState,
          playerInput: trimmed,
          ...(customBlueprint && sessionState.storyId === customBlueprint.id
            ? { customBlueprint }
            : {}),
          ...(choiceIndex !== undefined ? { choiceIndex } : {}),
          ...(hostContext ? { hostContext } : {}),
        }),
      });
      const data = (await res.json()) as {
        state?: GameState;
        turn?: DirectorTurnResponse;
        events?: SdkGameEvent[];
        error?: { message?: string } | string;
      };
      setLastPayload(JSON.stringify(data, null, 2));

      if (!res.ok || !data.state || !data.turn) {
        const msg =
          typeof data.error === 'string'
            ? data.error
            : data.error?.message || 'ส่งเทิร์นไม่สำเร็จ';
        setApiError(msg);
        setIsLoading(false);
        return;
      }

      setCustomAction('');
      setPendingHostItems([]);
      setSessionState(data.state);
      setCurrentTurn(data.turn);
      appendEvents(data.events ?? []);
      if (autoPlayVoice && data.turn.segments[0]) {
        void handlePlaySegmentVoice(data.turn.segments[0], data.state.storyId);
      }
    } catch {
      setApiError('เชื่อมต่อ /api/v1/sessions/turn ไม่สำเร็จ');
    } finally {
      setIsLoading(false);
    }
  };

  const handlePlaySegmentVoice = async (
    seg: DirectorTurnResponse['segments'][number],
    storyIdOverride?: string
  ) => {
    if (isSpeaking) return;
    setIsSpeaking(true);
    setApiError('');
    try {
      const res = await fetch('/api/v1/tts', {
        method: 'POST',
        headers: buildHeaders(),
        body: JSON.stringify({
          storyId: storyIdOverride ?? sessionState?.storyId ?? selectedStoryId,
          text: seg.text,
          spokenText: seg.spokenText,
          speaker: seg.speaker,
          mood: seg.mood,
          deliveryNote: seg.deliveryNote,
        }),
      });
      const data = (await res.json()) as {
        audioBase64?: string;
        mimeType?: string;
        provider?: string;
        fallback?: boolean;
        error?: { message?: string } | string;
      };
      if (!res.ok || !data.audioBase64) {
        setApiError(
          res.status === 401
            ? 'ต้องใส่ Passcode ด้านบนก่อนเรียก /api/v1/tts'
            : 'เสียงพากย์อยู่ในโหมด fallback หรือไม่พร้อมใช้งาน'
        );
        setIsSpeaking(false);
        return;
      }

      if (data.provider) {
        setLastTtsProvider(data.provider);
      }

      const audio = new Audio(
        `data:${data.mimeType || 'audio/mpeg'};base64,${data.audioBase64}`
      );
      audioRef.current?.pause();
      audioRef.current = audio;
      audio.onended = () => setIsSpeaking(false);
      audio.onerror = () => setIsSpeaking(false);
      await audio.play();
    } catch {
      setIsSpeaking(false);
    }
  };

  const handleTestStandaloneTts = async () => {
    const trimmed = ttsSampleText.trim();
    if (!trimmed || isTestingTts) return;
    setIsTestingTts(true);
    setTtsStatus('');
    setApiError('');
    try {
      const res = await fetch('/api/v1/tts', {
        method: 'POST',
        headers: buildHeaders(),
        body: JSON.stringify({
          storyId: selectedStoryId,
          text: trimmed,
          speaker: ttsSpeaker,
          mood: ttsMood,
          deliveryNote: '',
        }),
      });
      const data = (await res.json()) as {
        audioBase64?: string;
        mimeType?: string;
        provider?: string;
        fallback?: boolean;
        error?: { message?: string } | string;
      };
      if (!res.ok || !data.audioBase64) {
        setTtsStatus(
          res.status === 401
            ? 'ต้องใส่ Passcode ด้านบนก่อนเรียก /api/v1/tts'
            : 'ไม่สามารถสร้างเสียงได้ (ลองเช็ก provider หรือโหมด fallback)'
        );
        setIsTestingTts(false);
        return;
      }

      setTtsStatus(
        `สร้างเสียงสำเร็จ · provider: ${data.provider ?? 'unknown'} · ${data.mimeType ?? 'audio/mpeg'}`
      );
      setLastTtsProvider(data.provider ?? null);
      const audio = new Audio(
        `data:${data.mimeType || 'audio/mpeg'};base64,${data.audioBase64}`
      );
      audioRef.current?.pause();
      audioRef.current = audio;
      audio.onended = () => setIsTestingTts(false);
      audio.onerror = () => setIsTestingTts(false);
      await audio.play();
    } catch {
      setTtsStatus('เชื่อมต่อ /api/v1/tts ไม่สำเร็จ');
      setIsTestingTts(false);
    }
  };

  const handleCopySnippet = async () => {
    const ok = await copyText(
      buildEngineSnippet(activeTab, origin, selectedStoryId)
    );
    if (!ok) return;
    setCopiedCode(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopiedCode(false), 2000);
  };

  const handleGenerateCustomStory = async () => {
    const prompt = customPrompt.trim();
    if (prompt.length < 2 || isGeneratingStory) return;
    setIsGeneratingStory(true);
    setCustomStoryNotice('');
    setApiError('');
    try {
      const res = await fetch('/api/v1/stories/generate', {
        method: 'POST',
        headers: buildHeaders(),
        body: JSON.stringify({
          prompt,
          theme: customTheme,
          durationMinutes: 10,
        }),
      });
      const data = (await res.json()) as {
        blueprint?: StoryBlueprint;
        mode?: string;
        error?: { message?: string } | string;
      };
      setLastPayload(JSON.stringify(data, null, 2));
      if (!res.ok || !data.blueprint) {
        const msg =
          typeof data.error === 'string'
            ? data.error
            : data.error?.message ||
              (res.status === 401
                ? 'ต้องใส่ Passcode ด้านบนก่อนสร้าง Custom Story'
                : 'สร้าง Custom Story ไม่สำเร็จ');
        setCustomStoryNotice(msg);
        return;
      }
      setCustomBlueprint(data.blueprint);
      setCustomStoryNotice(
        `สร้างตลับ "${data.blueprint.title}" สำเร็จ (${data.mode ?? 'demo'}) — กด "เริ่มเซสชัน" เพื่อเล่นได้ทันที`
      );
    } catch {
      setCustomStoryNotice('เชื่อมต่อ /api/v1/stories/generate ไม่สำเร็จ');
    } finally {
      setIsGeneratingStory(false);
    }
  };

  const handleImportCartridge = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const raw = await file.text();
      const parsed = parseCartridgeJson(raw);
      if (!parsed.ok) {
        setCustomStoryNotice(parsed.error);
        return;
      }
      setCustomBlueprint(parsed.blueprint);
      setCustomStoryNotice(
        `นำเข้าตลับ "${parsed.blueprint.title}" เรียบร้อย — กด "เริ่มเซสชัน" เพื่อทดสอบ`
      );
    } catch {
      setCustomStoryNotice('อ่านไฟล์ .json ไม่สำเร็จ');
    }
  };

  const handleExportCartridge = () => {
    if (!customBlueprint) return;
    const blob = new Blob([serializeCartridgeJson(customBlueprint)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${customBlueprint.id}.ivoice.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <main className="ivoice-page-enter mx-auto flex min-h-dvh max-w-6xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="crimson" className="shrink-0 whitespace-nowrap">
              AI Storytelling + Voice SDK v1
            </Badge>
            <span className="font-mono text-xs text-muted-foreground">
              Zero iframe · Realtime Map + Thai TTS · Unity / Roblox / Web / Bot
            </span>
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
            iVoice Plug-in Engine Playground
          </h1>
          <p className="text-xs text-muted-foreground">
            เสียบสมอง <strong className="text-zinc-200">AI Storytelling</strong> (แผนที่สด + อีเวนต์มาตรฐาน) และ{' '}
            <strong className="text-zinc-200">Thai Voice Generation</strong> ผ่าน{' '}
            <code className="font-mono text-zinc-300">/api/v1/*</code> โดยใช้ UI ของเกมตัวเอง 100%
          </p>
        </div>

        <Link
          href="/"
          className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-border bg-card px-3 py-2 text-xs font-medium text-muted-foreground transition-colors duration-150 hover:border-zinc-700 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          กลับหน้าหลัก iVoice
        </Link>
      </header>

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: External Host Game Simulator */}
        <section className="flex flex-col gap-4 rounded-md border border-border bg-card p-4 sm:p-6 lg:col-span-7">
          <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
            <h2 className="text-sm font-semibold tracking-tight text-foreground">
              1. เกมจำลองภายนอก (Simulated Host Game)
            </h2>
            <span className="font-mono text-xs text-muted-foreground">
              {sessionState ? `Turn ${sessionState.turnCount} · ${sessionState.clockTime}` : 'Idle'}
            </span>
          </div>

          {/* Connection & Story Controls */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="flex flex-col gap-1">
              <label htmlFor="sdk-story" className="text-xs text-muted-foreground">
                ตลับเรื่อง (Cartridge)
              </label>
              <select
                id="sdk-story"
                value={selectedStoryId}
                onChange={(e) => {
                  setSelectedStoryId(e.target.value);
                  setCustomBlueprint(null);
                  setCustomStoryNotice('');
                }}
                className="min-h-[44px] w-full rounded-md border border-border bg-zinc-950 px-3 py-2.5 text-xs leading-5 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {stories.length > 0 ? (
                  stories.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))
                ) : (
                  <option value="rubber-plantation">บ้านร้างในป่ายาง · คู่หูไพม่อน</option>
                )}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="sdk-player" className="text-xs text-muted-foreground">
                ชื่อผู้เล่นในเกมหลัก
              </label>
              <Input
                id="sdk-player"
                value={playerName}
                onChange={(e) => setPlayerName(e.target.value)}
                placeholder="Alex"
                className="h-11 text-xs text-foreground"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="sdk-passcode" className="text-xs text-muted-foreground">
                Passcode (เช่น 404TEST)
              </label>
              <Input
                id="sdk-passcode"
                type="password"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="404TEST"
                className="h-11 text-xs text-foreground"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="default"
              size="sm"
              disabled={isLoading}
              onClick={() => void handleStartSession()}
              className="min-h-[44px]"
            >
              <Play className="h-4 w-4" aria-hidden="true" />
              {sessionState ? 'เริ่มเซสชันใหม่' : 'เริ่มเซสชัน (POST /start)'}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={isLoading}
              onClick={() =>
                setPendingHostItems((prev) =>
                  prev.includes('คีย์การ์ดลับจากเกมหลัก')
                    ? prev
                    : [...prev, 'คีย์การ์ดลับจากเกมหลัก']
                )
              }
              className="min-h-[44px] text-xs"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              ฉีดไอเทม “คีย์การ์ดลับ” จากเกมหลัก
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setAutoPlayVoice((prev) => !prev)}
              aria-pressed={autoPlayVoice}
              className={`min-h-[44px] text-xs ${
                autoPlayVoice ? 'border-accent bg-accent/15 text-foreground' : 'text-muted-foreground'
              }`}
            >
              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
              Auto-Play เสียงพากย์: {autoPlayVoice ? 'เปิด' : 'ปิด'}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setShowCustomBuilder((prev) => !prev)}
              aria-expanded={showCustomBuilder}
              className={`min-h-[44px] text-xs ${
                showCustomBuilder || customBlueprint
                  ? 'border-accent bg-accent/15 text-foreground'
                  : 'text-muted-foreground'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              + สร้าง / นำเข้า Custom Story
            </Button>
          </div>

          {customBlueprint && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-accent/40 bg-accent/10 px-3 py-2 text-xs">
              <span className="min-w-0 truncate text-foreground">
                กำลังใช้ตลับ Custom: <strong>{customBlueprint.title}</strong>
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleExportCartridge}
                  className="min-h-[36px] px-2 text-xs text-zinc-200"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  ส่งออก .json
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => {
                    setCustomBlueprint(null);
                    setCustomStoryNotice('');
                  }}
                  aria-label="ยกเลิกตลับ Custom"
                  className="min-h-[36px] min-w-[36px] text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </div>
            </div>
          )}

          {showCustomBuilder && (
            <div className="flex flex-col gap-2.5 rounded-md border border-border bg-zinc-950/70 p-3">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="sdk-custom-theme"
                    className="text-xs text-muted-foreground"
                  >
                    ธีมเรื่อง (Theme)
                  </label>
                  <select
                    id="sdk-custom-theme"
                    value={customTheme}
                    onChange={(e) =>
                      setCustomTheme(e.target.value as StoryTheme)
                    }
                    className="min-h-[44px] w-full rounded-md border border-border bg-card px-3 py-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {CUSTOM_THEME_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-col gap-1 sm:col-span-2">
                  <label
                    htmlFor="sdk-custom-prompt"
                    className="text-xs text-muted-foreground"
                  >
                    พรอมต์สร้าง Custom Story
                  </label>
                  <Input
                    id="sdk-custom-prompt"
                    value={customPrompt}
                    onChange={(e) => setCustomPrompt(e.target.value)}
                    placeholder="เช่น RPG อวกาศ หลุดเข้าไปในยานร้าง..."
                    aria-label="พรอมต์สร้าง Custom Story"
                    className="h-11 text-xs text-foreground"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  disabled={isGeneratingStory || customPrompt.trim().length < 2}
                  onClick={() => void handleGenerateCustomStory()}
                  className="min-h-[44px] text-xs"
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  {isGeneratingStory
                    ? 'กำลังสร้างตลับเรื่อง...'
                    : 'สร้าง Custom Story (POST /api/v1/stories/generate)'}
                </Button>
                <input
                  ref={importFileRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={(e) => void handleImportCartridge(e)}
                  className="hidden"
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => importFileRef.current?.click()}
                  className="min-h-[44px] text-xs"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  นำเข้าไฟล์ .ivoice.json
                </Button>
              </div>
              {customStoryNotice && (
                <p className="text-xs text-zinc-300">{customStoryNotice}</p>
              )}
            </div>
          )}

          {pendingHostItems.length > 0 && (
            <p className="border-l-2 border-accent pl-3 text-xs text-zinc-300">
              รอส่งเข้า iVoice ในเทิร์นถัดไป: {pendingHostItems.join(', ')}
            </p>
          )}

          {apiError && (
            <p role="alert" className="rounded border border-red-900/60 bg-red-950/20 px-3 py-2 text-xs text-red-400">
              {apiError}
            </p>
          )}

          {/* Simulated Host World State (Reacting to /api/v1 events[]) */}
          <div className="grid grid-cols-1 gap-3 rounded-md border border-border bg-zinc-950/80 p-3 text-xs sm:grid-cols-3">
            <div className="flex min-w-0 flex-col gap-1">
              <span className="text-muted-foreground">ประตูในเกมหลัก</span>
              <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                {hostDoorUnlocked ? (
                  <>
                    <LockOpen className="h-3.5 w-3.5 text-zinc-200" aria-hidden="true" />
                    ปลดล็อกแล้ว
                  </>
                ) : (
                  <>
                    <Lock className="h-3.5 w-3.5 text-red-400" aria-hidden="true" />
                    ล็อกอยู่
                  </>
                )}
              </span>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <span className="text-muted-foreground">เบาะแสที่ซิงก์</span>
              <span className="font-mono font-medium text-foreground tabular-nums">
                {hostSyncedClues.length} ชิ้น
              </span>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <span className="text-muted-foreground">ของในกระเป๋า</span>
              <span className="font-mono font-medium text-foreground tabular-nums">
                {sessionState?.worldState.inventory.length ?? 0} ชิ้น
              </span>
            </div>
            <div className="flex min-w-0 flex-col gap-1 border-t border-zinc-800/80 pt-2 sm:col-span-2">
              <span className="text-muted-foreground">ตำแหน่ง / แผนที่สด (sceneMap)</span>
              <span className="truncate font-medium text-foreground">
                {sessionState
                  ? `${sessionState.worldState.locationLabel}${
                      sessionState.worldState.sceneMap
                        ? ` · ${sessionState.worldState.sceneMap.nodes.length} โหนด`
                        : ''
                    }`
                  : 'รอเริ่มเซสชัน'}
              </span>
            </div>
            <div className="flex min-w-0 flex-col gap-1 border-t border-zinc-800/80 pt-2">
              <span className="text-muted-foreground">เส้นเรื่อง</span>
              <span className="font-medium text-foreground">
                {sessionState?.worldState.narrativeFrame === 'diverged'
                  ? 'หลุดสคริปต์ (AI งอกสด)'
                  : 'ตามเส้นเรื่อง'}
              </span>
            </div>
          </div>

          {/* Native Host Dialogue Renderer */}
          {currentTurn && sessionState ? (
            <div className="flex flex-col gap-3 rounded-md border border-border bg-zinc-950/60 p-4">
              <div className="flex flex-col gap-2">
                {currentTurn.segments.map((seg, idx) => (
                  <div
                    key={`${sessionState.turnCount}-${idx}`}
                    className="flex items-start justify-between gap-3 rounded border border-border/70 bg-card px-3 py-2.5"
                  >
                    <div className="flex min-w-0 flex-col gap-1">
                      <span className="font-mono text-xs text-red-400">
                        {seg.speaker} · {seg.mood}
                        {seg.sfx && seg.sfx !== 'none' ? ` · sfx:${seg.sfx}` : ''}
                      </span>
                      <p className="text-sm leading-relaxed text-zinc-100">
                        {seg.text}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={isSpeaking}
                      onClick={() => void handlePlaySegmentVoice(seg)}
                      aria-label="เล่นเสียงจาก /api/v1/tts"
                      className="min-h-[44px] min-w-[44px] shrink-0 text-muted-foreground hover:text-foreground"
                    >
                      <Volume2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                ))}
              </div>

              {sessionState.ended ? (
                <div className="rounded border border-red-900/60 bg-red-950/20 p-3 text-xs">
                  <p className="font-semibold text-foreground">
                    ENDED · {sessionState.endingTitle}
                  </p>
                  <p className="mt-1 text-muted-foreground">
                    {sessionState.endingSummary}
                  </p>
                </div>
              ) : (
                <>
                  <div className="flex flex-col gap-2 pt-1">
                    {currentTurn.choices.map((c, idx) => (
                      <Button
                        key={c.id}
                        type="button"
                        variant="choice"
                        disabled={isLoading}
                        onClick={() => void handleSendTurn(c.label, idx)}
                        className="min-h-[44px] text-xs"
                      >
                        {c.label}
                      </Button>
                    ))}
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleSendTurn(customAction);
                    }}
                    className="flex items-center gap-2 pt-1"
                  >
                    <Input
                      value={customAction}
                      onChange={(e) => setCustomAction(e.target.value)}
                      disabled={isLoading}
                      placeholder="หรือพิมพ์คำสั่งอิสระจากเกมหลักส่งไป /api/v1/sessions/turn..."
                      aria-label="พิมพ์คำสั่งส่งเข้า API"
                      className="min-h-[44px] text-xs"
                    />
                    <Button
                      type="submit"
                      variant="default"
                      size="icon"
                      disabled={isLoading || !customAction.trim()}
                      aria-label="ส่งคำสั่ง"
                      className="min-h-[44px] min-w-[44px] shrink-0"
                    >
                      <Send className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </form>
                </>
              )}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2 rounded-md border border-dashed border-border bg-zinc-950/40 px-4 py-8 text-center text-xs text-muted-foreground">
              <KeyRound className="h-5 w-5 text-zinc-500" aria-hidden="true" />
              <p>
                ใส่ Passcode (<code className="font-mono text-zinc-300">404TEST</code>) แล้วกด{' '}
                <strong className="text-zinc-200">เริ่มเซสชัน</strong> เพื่อทดสอบเรียก{' '}
                <code className="font-mono text-zinc-300">/api/v1/sessions/start</code> จริง
              </p>
            </div>
          )}
        </section>

        {/* Right: Live Events Stream + Copy-Paste Multi-Engine Snippets */}
        <section className="flex flex-col gap-4 lg:col-span-5">
          {/* Live Events */}
          <div className="flex flex-col gap-3 rounded-md border border-border bg-card p-4 sm:p-5">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
              <h2 className="text-sm font-semibold tracking-tight text-foreground">
                2. Structured Events Stream
              </h2>
              <span className="font-mono text-xs text-muted-foreground">
                events[]
              </span>
            </div>

            {eventLog.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                ยังไม่มีอีเวนต์ — เมื่อเริ่มเซสชันหรือพบเบาะแส อีเวนต์มาตรฐานจะวิ่งเข้ามาที่นี่เพื่อให้เกมหลักดักไปใช้งานต่อได้ทันที
              </p>
            ) : (
              <ul className="flex max-h-48 flex-col gap-1.5 overflow-y-auto pr-1 font-mono text-xs">
                {eventLog.map((entry) => (
                  <li
                    key={entry.id}
                    className="flex items-start justify-between gap-2 rounded border border-border/70 bg-zinc-950/80 px-2.5 py-1.5"
                  >
                    <span className="text-red-400">{entry.event.type}</span>
                    <span className="truncate text-zinc-300">
                      {'clue' in entry.event
                        ? entry.event.clue
                        : 'item' in entry.event
                          ? entry.event.item
                          : 'endingTitle' in entry.event
                            ? `${entry.event.endingTier}: ${entry.event.endingTitle}`
                            : 'locationLabel' in entry.event
                              ? `${entry.event.locationLabel}${entry.event.nodeId ? ` (${entry.event.nodeId})` : ''}`
                              : 'nodeId' in entry.event
                                ? `${entry.event.label} [${entry.event.kind}]`
                                : 'frame' in entry.event
                                  ? entry.event.frame
                                  : 'seconds' in entry.event
                                    ? `${entry.event.seconds}s: ${entry.event.prompt}`
                                    : 'title' in entry.event
                                      ? entry.event.title
                                      : 'name' in entry.event
                                        ? `${entry.event.name} (${entry.event.delta > 0 ? '+' : ''}${entry.event.delta})`
                                        : 'field' in entry.event
                                          ? `${entry.event.field}=${String(entry.event.value)}`
                                          : ''}
                    </span>
                    <span className="shrink-0 text-muted-foreground">
                      {entry.time}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            <details className="rounded border border-border bg-zinc-950/80 p-2.5 text-xs">
              <summary className="cursor-pointer rounded font-mono text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                ดู Raw JSON Response ล่าสุด
              </summary>
              <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap break-words font-mono text-xs text-zinc-300">
                {lastPayload}
              </pre>
            </details>
          </div>

          {/* Standalone Voice Generation Tester (/api/v1/tts) */}
          <div className="flex flex-col gap-3 rounded-md border border-border bg-card p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2 border-b border-zinc-800 pb-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold tracking-tight text-foreground">
                <Volume2 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                3. ทดสอบ Voice Generation
              </h2>
              <span className="font-mono text-xs text-muted-foreground">
                {lastTtsProvider ? `provider: ${lastTtsProvider}` : '/api/v1/tts'}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <label htmlFor="tts-speaker" className="text-xs text-muted-foreground">
                  ตัวละคร (speaker)
                </label>
                <select
                  id="tts-speaker"
                  value={ttsSpeaker}
                  onChange={(e) => setTtsSpeaker(e.target.value as SpeakerId)}
                  className="min-h-[44px] w-full rounded-md border border-border bg-zinc-950 px-3 py-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {SPEAKER_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="tts-mood" className="text-xs text-muted-foreground">
                  อารมณ์ (mood)
                </label>
                <select
                  id="tts-mood"
                  value={ttsMood}
                  onChange={(e) => setTtsMood(e.target.value as MoodType)}
                  className="min-h-[44px] w-full rounded-md border border-border bg-zinc-950 px-3 py-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {MOOD_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <Input
              value={ttsSampleText}
              onChange={(e) => setTtsSampleText(e.target.value)}
              placeholder="พิมพ์บทพูดภาษาไทยเพื่อทดสอบเจนเสียง..."
              aria-label="บทพูดสำหรับทดสอบ Voice Generation"
              className="h-11 text-xs text-foreground"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={isTestingTts || !ttsSampleText.trim()}
                onClick={() => void handleTestStandaloneTts()}
                className="min-h-[44px] text-xs"
              >
                <Volume2 className="h-4 w-4" aria-hidden="true" />
                {isTestingTts ? 'กำลังสร้างและเล่นเสียง...' : 'สร้างและเล่นเสียง (POST /api/v1/tts)'}
              </Button>
              {ttsStatus && (
                <span className="font-mono text-xs text-zinc-300">
                  {ttsStatus}
                </span>
              )}
            </div>
          </div>

          {/* Copy-Paste Multi-Engine Snippets */}
          <div className="flex flex-col gap-3 rounded-md border border-border bg-card p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2 border-b border-zinc-800 pb-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold tracking-tight text-foreground">
                <Code2 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                4. โค้ดเสียบเข้าเกมอื่น
              </h2>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void handleCopySnippet()}
                className="min-h-[44px] text-xs text-muted-foreground"
              >
                {copiedCode ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-zinc-200" aria-hidden="true" />
                    คัดลอกแล้ว
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    คัดลอกโค้ด
                  </>
                )}
              </Button>
            </div>

            <div className="flex flex-wrap gap-1.5" role="tablist">
              {ENGINE_TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === t.id}
                  onClick={() => setActiveTab(t.id)}
                  className={`min-h-[44px] cursor-pointer rounded border px-2.5 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    activeTab === t.id
                      ? 'border-accent bg-accent/15 text-foreground'
                      : 'border-border bg-zinc-950 text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <pre className="max-h-72 overflow-auto rounded border border-border bg-zinc-950 p-3 font-mono text-xs leading-relaxed text-zinc-200">
              {buildEngineSnippet(activeTab, origin, selectedStoryId)}
            </pre>
          </div>
        </section>
      </div>
    </main>
  );
}
