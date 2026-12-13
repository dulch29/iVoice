'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Headphones,
  Link2,
  Minus,
  Play,
  Plus,
  Users,
} from 'lucide-react';
import { CustomEpisodeStudio } from '@/components/CustomEpisodeStudio';
import { PasscodePrompt } from '@/components/PasscodePrompt';
import { StorySelector } from '@/components/StorySelector';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { RoomPublicView } from '@/lib/multiplayer/types';
import { clearStoredPasscode, getApiHeaders } from '@/lib/security/client-auth';
import { copyText } from '@/lib/share';
import { updateGameOptions, useGameOptions } from '@/lib/storage/options';
import { useCustomStories } from '@/lib/storage/progress';
import {
  getStoryBackgroundImage,
  getStoryById,
  listStorySummaries,
  STORIES,
  type StorySummary,
} from '@/stories/registry';

const BUILTIN_SUMMARIES = listStorySummaries();
const POLL_INTERVAL_MS = 2000;
const MAX_CONSECUTIVE_404 = 3;
const MP_NAME_STORAGE_KEY = 'ivoice:mp-name';

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background';

// Same rule as the server: names made only of zero-width / control characters count as empty
const INVISIBLE_NAME_CHARS =
  /[\u0000-\u001F\u007F\u00AD\u034F\u115F\u1160\u180E\u200B-\u200F\u2028-\u202F\u2060-\u206F\u3164\uFEFF]/g;

function cleanNickname(raw: string): string {
  return raw.replace(INVISIBLE_NAME_CHARS, '').trim().replace(/\s+/g, ' ');
}

function getSavedNickname(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.sessionStorage.getItem(MP_NAME_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

function saveNickname(name: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(MP_NAME_STORAGE_KEY, name.trim());
  } catch {
    // ignore storage failures
  }
}

export interface MultiplayerLobbyProps {
  initialStoryId?: string;
  initialJoinCode?: string;
  onBack: () => void;
  onUnlockAudio: () => Promise<void>;
  onEnterStage: (room: RoomPublicView, playerId: string) => void;
}

export function MultiplayerLobby({
  initialStoryId,
  initialJoinCode = '',
  onBack,
  onUnlockAudio,
  onEnterStage,
}: MultiplayerLobbyProps) {
  const customStories = useCustomStories();
  const options = useGameOptions();
  const defaultStoryId =
    initialStoryId || BUILTIN_SUMMARIES[0]?.id || Object.values(STORIES)[0].id;
  const [tab, setTab] = useState<'create' | 'join'>(
    initialJoinCode ? 'join' : 'create'
  );
  const [selectedStoryId, setSelectedStoryId] = useState(defaultStoryId);
  const [nickname, setNickname] = useState(getSavedNickname);
  const [joinCode, setJoinCode] = useState(initialJoinCode.toUpperCase());
  const [room, setRoom] = useState<RoomPublicView | null>(null);
  const [playerId, setPlayerId] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [needsPasscode, setNeedsPasscode] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [showCustomStudio, setShowCustomStudio] = useState(false);

  const enteredStageRef = useRef(false);
  const missCountRef = useRef(0);
  const roomRef = useRef<RoomPublicView | null>(room);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const linkTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    roomRef.current = room;
  }, [room]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      if (linkTimerRef.current) clearTimeout(linkTimerRef.current);
    };
  }, []);

  const allSummaries = useMemo<StorySummary[]>(() => {
    const customSummaries: StorySummary[] = customStories.map((story) => ({
      id: story.id,
      title: story.title,
      subtitle: story.subtitle,
      theme: story.theme,
      endingIds: story.endings.map((e) => e.id),
    }));
    return [...BUILTIN_SUMMARIES, ...customSummaries];
  }, [customStories]);

  const selectedBlueprint = useMemo(() => {
    return (
      getStoryById(selectedStoryId) ??
      customStories.find((s) => s.id === selectedStoryId) ??
      Object.values(STORIES)[0]
    );
  }, [selectedStoryId, customStories]);

  const roomCode = room?.code ?? '';
  const roomStatus = room?.status ?? null;

  // Poll room state while waiting in lobby
  useEffect(() => {
    if (!roomCode || !playerId || !roomStatus) return;
    if (roomStatus !== 'lobby') {
      if (!enteredStageRef.current && roomRef.current) {
        enteredStageRef.current = true;
        onEnterStage(roomRef.current, playerId);
      }
      return;
    }

    let cancelled = false;
    const pollAbort = new AbortController();
    missCountRef.current = 0;

    const poll = async () => {
      try {
        const res = await fetch(`/api/rooms/${encodeURIComponent(roomCode)}`, {
          headers: {
            ...getApiHeaders(),
            'x-ivoice-player': playerId,
          },
          cache: 'no-store',
          signal: pollAbort.signal,
        });
        if (cancelled) return;
        if (res.status === 404) {
          missCountRef.current += 1;
          if (missCountRef.current >= MAX_CONSECUTIVE_404) {
            setError('ห้องนี้ถูกปิดหรือหมดอายุแล้ว');
            setRoom(null);
            setPlayerId('');
          }
          return;
        }
        if (!res.ok) return;
        const data = (await res.json()) as { room?: RoomPublicView };
        if (cancelled || !data.room) return;
        missCountRef.current = 0;
        setRoom(data.room);
        if (data.room.status !== 'lobby' && !enteredStageRef.current) {
          enteredStageRef.current = true;
          onEnterStage(data.room, playerId);
        }
      } catch {
        // transient network hiccup — next poll will recover
      }
    };

    const interval = setInterval(() => {
      void poll();
    }, POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      pollAbort.abort();
      clearInterval(interval);
    };
  }, [roomCode, roomStatus, playerId, onEnterStage]);

  const handleUnlockAudio = async () => {
    try {
      await onUnlockAudio();
      setAudioUnlocked(true);
    } catch {
      // ignore audio context errors
    }
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = cleanNickname(nickname);
    if (!trimmedName || isSubmitting) return;

    setError('');
    setNotice('');
    setIsSubmitting(true);
    saveNickname(trimmedName);
    await handleUnlockAudio();

    try {
      const isBuiltin = Boolean(getStoryById(selectedBlueprint.id));
      const res = await fetch('/api/rooms', {
        method: 'POST',
        headers: getApiHeaders(),
        body: JSON.stringify({
          hostName: trimmedName,
          storyId: selectedBlueprint.id,
          ...(isBuiltin ? {} : { customBlueprint: selectedBlueprint }),
        }),
      });

      if (res.status === 401) {
        clearStoredPasscode();
        setNeedsPasscode(true);
        setIsSubmitting(false);
        return;
      }

      const data = (await res.json()) as {
        room?: RoomPublicView;
        playerId?: string;
        error?: string;
      };

      if (!res.ok || !data.room || !data.playerId) {
        setError(data.error || 'ไม่สามารถสร้างห้องได้');
        setIsSubmitting(false);
        return;
      }

      enteredStageRef.current = false;
      setPlayerId(data.playerId);
      setRoom(data.room);
      setIsSubmitting(false);
    } catch {
      setError('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ');
      setIsSubmitting(false);
    }
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = cleanNickname(nickname);
    const cleanedCode = joinCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!trimmedName || cleanedCode.length !== 4 || isSubmitting) return;

    setError('');
    setNotice('');
    setIsSubmitting(true);
    saveNickname(trimmedName);
    await handleUnlockAudio();

    try {
      const res = await fetch(
        `/api/rooms/${encodeURIComponent(cleanedCode)}/join`,
        {
          method: 'POST',
          headers: getApiHeaders(),
          body: JSON.stringify({ playerName: trimmedName }),
        }
      );

      if (res.status === 401) {
        clearStoredPasscode();
        setNeedsPasscode(true);
        setIsSubmitting(false);
        return;
      }

      const data = (await res.json()) as {
        room?: RoomPublicView;
        playerId?: string;
        error?: string;
      };

      if (!res.ok || !data.room || !data.playerId) {
        setError(data.error || 'ไม่สามารถเข้าร่วมห้องได้');
        setIsSubmitting(false);
        return;
      }

      enteredStageRef.current = false;
      setPlayerId(data.playerId);
      setRoom(data.room);
      setIsSubmitting(false);
    } catch {
      setError('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ');
      setIsSubmitting(false);
    }
  };

  const handleStartRoom = async () => {
    if (!room || !playerId || isStarting) return;
    setError('');
    setNotice('');
    setIsStarting(true);
    await handleUnlockAudio();

    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(room.code)}`, {
        method: 'POST',
        headers: {
          ...getApiHeaders(),
          'x-ivoice-player': playerId,
        },
        body: JSON.stringify({ action: 'start' }),
      });

      if (res.status === 401) {
        clearStoredPasscode();
        setNeedsPasscode(true);
        setIsStarting(false);
        return;
      }

      const data = (await res.json()) as {
        room?: RoomPublicView;
        error?: string;
      };

      if (!res.ok || !data.room) {
        setError(data.error || 'ไม่สามารถเริ่มเกมได้');
        setIsStarting(false);
        return;
      }

      setRoom(data.room);
      setIsStarting(false);
      if (!enteredStageRef.current) {
        enteredStageRef.current = true;
        onEnterStage(data.room, playerId);
      }
    } catch {
      setError('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ');
      setIsStarting(false);
    }
  };

  const handleLeaveLobby = async () => {
    const leavingCode = room?.code;
    const leavingPlayerId = playerId;
    // Clear local room state first so polling aborts immediately before leave/delete
    setRoom(null);
    setPlayerId('');
    setError('');
    setNotice('');
    if (leavingCode && leavingPlayerId) {
      try {
        await fetch(`/api/rooms/${encodeURIComponent(leavingCode)}`, {
          method: 'POST',
          headers: {
            ...getApiHeaders(),
            'x-ivoice-player': leavingPlayerId,
          },
          body: JSON.stringify({ action: 'leave' }),
        });
      } catch {
        // ignore leave failure
      }
    }
  };

  const handleCopyCode = async () => {
    if (!room) return;
    const ok = await copyText(room.code);
    if (!ok) return;
    setCopiedCode(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopiedCode(false), 2000);
  };

  const handleCopyInviteLink = async () => {
    if (!room) return;
    const url = `${window.location.origin}/?room=${encodeURIComponent(room.code)}`;
    const ok = await copyText(url);
    if (!ok) return;
    setCopiedLink(true);
    if (linkTimerRef.current) clearTimeout(linkTimerRef.current);
    linkTimerRef.current = setTimeout(() => setCopiedLink(false), 2000);
  };

  const activeLobbyStory =
    getStoryById(room?.storyId ?? selectedStoryId) ??
    customStories.find((s) => s.id === (room?.storyId ?? selectedStoryId));
  const lobbyBackdrop = getStoryBackgroundImage(activeLobbyStory);

  return (
    <main className="relative mx-auto flex min-h-dvh max-w-lg flex-col justify-center overflow-hidden px-6 py-8">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-cover bg-center opacity-20"
        style={{ backgroundImage: `url('${lobbyBackdrop}')` }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-gradient-to-b from-zinc-950/90 via-zinc-950/75 to-zinc-950"
      />
      {options.vhsEffects && (
        <div
          aria-hidden="true"
          className="ivoice-vhs-scanlines pointer-events-none fixed inset-0 z-10"
        />
      )}

      {needsPasscode && (
        <PasscodePrompt
          onSubmit={() => {
            setNeedsPasscode(false);
            setError('');
            setNotice('บันทึกรหัสผ่านแล้ว กรุณากดยืนยันอีกครั้ง');
          }}
          onCancel={() => setNeedsPasscode(false)}
        />
      )}

      <section className="relative z-20 flex flex-col gap-6">
        <div className="flex items-center justify-between border-b border-zinc-900 pb-3">
          <div className="flex items-center gap-2 font-mono text-xs text-muted-foreground">
            <span>iVoice · Co-op 2–4 คน</span>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={room ? () => void handleLeaveLobby() : onBack}
            aria-label={room ? 'ออกจากห้อง' : 'กลับหน้าเมนูหลัก'}
            className="min-h-[44px] text-xs text-muted-foreground"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            {room ? 'ออกจากห้อง' : 'กลับเมนู'}
          </Button>
        </div>

        {room ? (
          /* Waiting Room View */
          <div key="lobby-waiting" className="ivoice-panel-enter flex flex-col gap-6">
            <div className="flex flex-col gap-3 rounded-md border border-border bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">
                  รหัสห้อง (ส่งให้เพื่อนกรอกเพื่อเข้าร่วม)
                </span>
                <Badge variant="crimson">
                  {room.players.length}/{room.maxPlayers} คน
                </Badge>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-900 pt-3">
                <span
                  data-testid="room-code"
                  className="font-mono text-3xl font-semibold tracking-[0.25em] text-foreground"
                >
                  {room.code}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="min-h-[44px]"
                    aria-label="คัดลอกรหัสห้อง"
                    onClick={() => void handleCopyCode()}
                  >
                    {copiedCode ? (
                      <>
                        <Check
                          className="h-4 w-4 text-red-400"
                          aria-hidden="true"
                        />
                        คัดลอกแล้ว
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4" aria-hidden="true" />
                        รหัส
                      </>
                    )}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="min-h-[44px]"
                    aria-label="คัดลอกลิงก์ชวนเพื่อน"
                    onClick={() => void handleCopyInviteLink()}
                  >
                    {copiedLink ? (
                      <>
                        <Check
                          className="h-4 w-4 text-red-400"
                          aria-hidden="true"
                        />
                        คัดลอกแล้ว
                      </>
                    ) : (
                      <>
                        <Link2 className="h-4 w-4" aria-hidden="true" />
                        ลิงก์
                      </>
                    )}
                  </Button>
                </div>
              </div>
            </div>

            <div className="border-l-2 border-accent pl-3">
              <p className="text-sm font-medium text-foreground">
                {room.storyTitle}
              </p>
              <p className="mt-1 font-mono text-xs text-muted-foreground">
                {room.storySubtitle}
              </p>
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Users className="h-4 w-4" aria-hidden="true" />
                <span>สมาชิกในห้อง</span>
              </div>
              <ul className="flex flex-col divide-y divide-zinc-900 rounded-md border border-border bg-card">
                {room.players.map((p) => (
                  <li
                    key={p.publicId}
                    className="flex items-center justify-between px-3 py-3 text-sm"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2 w-2 rounded-full bg-red-600"
                        aria-hidden="true"
                      />
                      <span className="text-foreground">{p.name}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {p.isSelf && <Badge variant="muted">คุณ</Badge>}
                      {p.isHost && <Badge variant="crimson">เจ้าของห้อง</Badge>}
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-xs text-muted-foreground">
                โหมดการแสดงผล (ตั้งค่าเฉพาะเครื่องของคุณ)
              </span>
              <div
                role="group"
                aria-label="โหมดการแสดงผล"
                className="grid grid-cols-2 gap-1 rounded-md border border-border bg-zinc-950 p-1"
              >
                <Button
                  type="button"
                  variant={
                    options.visualMode === 'audio-only' ? 'default' : 'ghost'
                  }
                  size="sm"
                  aria-pressed={options.visualMode === 'audio-only'}
                  onClick={() =>
                    updateGameOptions({ visualMode: 'audio-only' })
                  }
                  className="min-h-[36px] text-xs"
                >
                  เสียงล้วน
                </Button>
                <Button
                  type="button"
                  variant={
                    options.visualMode === 'visual-minimap'
                      ? 'default'
                      : 'ghost'
                  }
                  size="sm"
                  aria-pressed={options.visualMode === 'visual-minimap'}
                  onClick={() =>
                    updateGameOptions({ visualMode: 'visual-minimap' })
                  }
                  className="min-h-[36px] text-xs"
                >
                  ภาพ + แผนที่
                </Button>
              </div>
            </div>

            {!audioUnlocked && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void handleUnlockAudio()}
                className="min-h-[44px] justify-start text-xs"
              >
                <Headphones
                  className="h-4 w-4 text-red-400"
                  aria-hidden="true"
                />
                แตะเพื่อเตรียมระบบเสียงให้พร้อมเล่นทันที
              </Button>
            )}

            {notice && <p className="text-xs text-muted-foreground">{notice}</p>}
            {error && <p className="text-xs text-red-400">{error}</p>}

            {room.isHost ? (
              <div className="flex flex-col gap-2">
                <Button
                  type="button"
                  variant="default"
                  size="lg"
                  className="min-h-[44px]"
                  disabled={isStarting}
                  onClick={() => void handleStartRoom()}
                >
                  <Play className="h-4 w-4" aria-hidden="true" />
                  {isStarting
                    ? 'กำลังเริ่มเทปพร้อมกัน...'
                    : 'เริ่มฟังเทปพร้อมกัน'}
                </Button>
                {room.players.length < 2 && (
                  <p className="text-center text-xs text-muted-foreground">
                    ส่งรหัส {room.code} ให้เพื่อนเข้าร่วม หรือกดเริ่มฟังเทปได้เลย
                  </p>
                )}
              </div>
            ) : (
              <div className="rounded-md border border-border bg-card px-4 py-3 text-center text-xs text-muted-foreground">
                กำลังรอเจ้าของห้องกดเริ่มฟังเทปพร้อมกัน...
              </div>
            )}
          </div>
        ) : (
          /* Create or Join Form */
          <div key="lobby-entry" className="ivoice-panel-enter flex flex-col gap-6">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-foreground">
                เล่นกับเพื่อนพร้อมกัน
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                ฟังเทปพร้อมกัน 2–4 คน พูดหรือพิมพ์การกระทำของแต่ละคนในเทิร์นเดียว
                แล้วให้ระบบร้อยเรียงผลลัพธ์ของทุกคนเข้าด้วยกัน
              </p>
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-xs text-muted-foreground">
                โหมดการแสดงผล
              </span>
              <div
                role="group"
                aria-label="โหมดการแสดงผล"
                className="grid grid-cols-2 gap-1 rounded-md border border-border bg-zinc-950 p-1"
              >
                <Button
                  type="button"
                  variant={
                    options.visualMode === 'audio-only' ? 'default' : 'ghost'
                  }
                  size="sm"
                  aria-pressed={options.visualMode === 'audio-only'}
                  onClick={() =>
                    updateGameOptions({ visualMode: 'audio-only' })
                  }
                  className="min-h-[36px] text-xs"
                >
                  เสียงล้วน
                </Button>
                <Button
                  type="button"
                  variant={
                    options.visualMode === 'visual-minimap'
                      ? 'default'
                      : 'ghost'
                  }
                  size="sm"
                  aria-pressed={options.visualMode === 'visual-minimap'}
                  onClick={() =>
                    updateGameOptions({ visualMode: 'visual-minimap' })
                  }
                  className="min-h-[36px] text-xs"
                >
                  ภาพ + แผนที่
                </Button>
              </div>
            </div>

            <div
              role="tablist"
              aria-label="เลือกสร้างห้องหรือเข้าห้อง"
              className="grid grid-cols-2 border-b border-zinc-900"
            >
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'create'}
                onClick={() => {
                  setTab('create');
                  setError('');
                  setNotice('');
                }}
                className={`min-h-[44px] cursor-pointer rounded-t-md border-b-2 pb-2 text-sm font-medium transition-colors duration-150 ${FOCUS_RING} ${
                  tab === 'create'
                    ? 'border-accent text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground'
                }`}
              >
                สร้างห้องใหม่
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'join'}
                onClick={() => {
                  setTab('join');
                  setError('');
                  setNotice('');
                }}
                className={`min-h-[44px] cursor-pointer rounded-t-md border-b-2 pb-2 text-sm font-medium transition-colors duration-150 ${FOCUS_RING} ${
                  tab === 'join'
                    ? 'border-accent text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground'
                }`}
              >
                เข้าห้องด้วยรหัส
              </button>
            </div>

            {tab === 'create' ? (
              <form
                key="create"
                onSubmit={(e) => void handleCreateRoom(e)}
                className="ivoice-panel-enter flex flex-col gap-4"
              >
                <div className="flex flex-col gap-2">
                  <label
                    htmlFor="mp-host-name"
                    className="text-xs text-muted-foreground"
                  >
                    ชื่อเล่นของคุณ (ตัวละครจะเรียกชื่อนี้ในเรื่อง)
                  </label>
                  <Input
                    id="mp-host-name"
                    value={nickname}
                    onChange={(e) => setNickname(e.target.value)}
                    maxLength={24}
                    placeholder="เช่น นัท, พิม, ก้อง"
                    disabled={isSubmitting}
                    className="min-h-[44px]"
                    required
                  />
                </div>

                <StorySelector
                  stories={allSummaries}
                  selectedId={selectedBlueprint.id}
                  onSelect={setSelectedStoryId}
                />

                <div className="flex flex-col gap-2 border-t border-zinc-800 pt-2">
                  <button
                    type="button"
                    aria-expanded={showCustomStudio}
                    onClick={() => setShowCustomStudio((v) => !v)}
                    className={`flex min-h-[44px] cursor-pointer items-center gap-2 rounded-md px-2 text-left text-xs text-zinc-200 transition-colors duration-150 hover:bg-zinc-900 hover:text-white ${FOCUS_RING}`}
                  >
                    {showCustomStudio ? (
                      <Minus className="h-4 w-4 text-red-500" aria-hidden="true" />
                    ) : (
                      <Plus className="h-4 w-4 text-red-500" aria-hidden="true" />
                    )}
                    <span>สร้างตอน Custom ใหม่สำหรับเล่น Co-op</span>
                  </button>

                  {showCustomStudio && (
                    <CustomEpisodeStudio
                      coopActionLabel="เลือกตอนนี้สำหรับสร้างห้อง Co-op"
                      onGenerated={(bp) => {
                        setSelectedStoryId(bp.id);
                      }}
                      onPlayCoop={(bp) => {
                        setSelectedStoryId(bp.id);
                        setShowCustomStudio(false);
                        setNotice(`เลือกตอน “${bp.title}” แล้ว — กด "สร้างห้อง" ด้านล่างได้เลย`);
                      }}
                      onUnauthorized={() => setNeedsPasscode(true)}
                    />
                  )}
                </div>

                {notice && (
                  <p className="text-xs text-muted-foreground">{notice}</p>
                )}
                {error && <p className="text-xs text-red-400">{error}</p>}

                <Button
                  type="submit"
                  variant="default"
                  size="lg"
                  className="min-h-[44px]"
                  disabled={isSubmitting || !cleanNickname(nickname)}
                >
                  {isSubmitting ? 'กำลังสร้างห้อง...' : 'สร้างห้อง'}
                </Button>
              </form>
            ) : (
              <form
                key="join"
                onSubmit={(e) => void handleJoinRoom(e)}
                className="ivoice-panel-enter flex flex-col gap-4"
              >
                <div className="flex flex-col gap-2">
                  <label
                    htmlFor="mp-join-name"
                    className="text-xs text-muted-foreground"
                  >
                    ชื่อเล่นของคุณ
                  </label>
                  <Input
                    id="mp-join-name"
                    value={nickname}
                    onChange={(e) => setNickname(e.target.value)}
                    maxLength={24}
                    placeholder="เช่น นัท, พิม, ก้อง"
                    disabled={isSubmitting}
                    className="min-h-[44px]"
                    required
                  />
                </div>

                <div className="flex flex-col gap-2">
                  <label
                    htmlFor="mp-join-code"
                    className="text-xs text-muted-foreground"
                  >
                    รหัสห้อง 4 ตัวอักษร
                  </label>
                  <Input
                    id="mp-join-code"
                    value={joinCode}
                    onChange={(e) =>
                      setJoinCode(
                        e.target.value
                          .toUpperCase()
                          .replace(/[^A-Z0-9]/g, '')
                          .slice(0, 4)
                      )
                    }
                    maxLength={4}
                    placeholder="เช่น K7M2"
                    disabled={isSubmitting}
                    required
                    className={`min-h-[44px] text-base placeholder:font-sans placeholder:tracking-normal placeholder:normal-case ${
                      joinCode.length > 0
                        ? 'font-mono tracking-[0.25em] uppercase'
                        : 'font-sans tracking-normal'
                    }`}
                  />
                </div>

                {notice && (
                  <p className="text-xs text-muted-foreground">{notice}</p>
                )}
                {error && <p className="text-xs text-red-400">{error}</p>}

                <Button
                  type="submit"
                  variant="default"
                  size="lg"
                  className="min-h-[44px]"
                  disabled={
                    isSubmitting ||
                    !cleanNickname(nickname) ||
                    joinCode.trim().length !== 4
                  }
                >
                  {isSubmitting ? 'กำลังเข้าห้อง...' : 'เข้าร่วมห้อง'}
                </Button>
              </form>
            )}
          </div>
        )}
      </section>
    </main>
  );
}
