'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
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
import { VisualModeToggle } from '@/components/stage/VisualModeToggle';
import { StorySelector } from '@/components/StorySelector';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { RoomPublicView } from '@/lib/multiplayer/types';
import { clearStoredPasscode, getApiHeaders } from '@/lib/security/client-auth';
import { copyText } from '@/lib/share';
import { useGameOptions } from '@/lib/storage/options';
import { useCustomStories } from '@/lib/storage/progress';
import {
  getStoryBackgroundImage,
  getStoryById,
  isCasualTheme,
  listStorySummaries,
  STORIES,
  STORY_THEME_LABELS,
  type StorySummary,
} from '@/stories/registry';
import type {
  BotArchetype,
  CastAssignment,
  PlayableCastMember,
} from '@/stories/types';

type RoomWithCastView = RoomPublicView & {
  castAssignments?: CastAssignment[];
  selfCastId?: string | null;
};

const BOT_ARCHETYPE_LABELS: Record<BotArchetype, string> = {
  bold: 'สายบวก',
  cautious: 'สายระวัง',
  planner: 'สายวางแผน',
  schemer: 'สายกับดัก',
  support: 'สายซัพพอร์ต',
};

const BUILTIN_SUMMARIES = listStorySummaries();
const POLL_INTERVAL_MS = 2000;
const MAX_CONSECUTIVE_404 = 3;
const MP_NAME_STORAGE_KEY = 'ivoice:mp-name';
const MP_JOIN_MUTED_STORAGE_KEY = 'ivoice:mp-join-muted';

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
  castAssignmentsOverride?: CastAssignment[];
  onSelectCast?: (castId: string) => void | Promise<void>;
  onBack: () => void;
  onUnlockAudio: () => Promise<void>;
  onEnterStage: (room: RoomPublicView, playerId: string) => void;
}

export function MultiplayerLobby({
  initialStoryId,
  initialJoinCode = '',
  castAssignmentsOverride,
  onSelectCast,
  onBack,
  onUnlockAudio,
  onEnterStage,
}: MultiplayerLobbyProps) {
  const customStories = useCustomStories();
  const options = useGameOptions();
  const defaultStoryId =
    initialStoryId || BUILTIN_SUMMARIES[0]?.id || Object.values(STORIES)[0].id;
  const [selectedStoryId, setSelectedStoryId] = useState(defaultStoryId);
  const [hoverStoryId, setHoverStoryId] = useState<string | null>(null);
  const [showTapePicker, setShowTapePicker] = useState(false);
  const [nickname, setNickname] = useState(getSavedNickname);
  const [joinCode, setJoinCode] = useState(initialJoinCode.toUpperCase());
  const [room, setRoom] = useState<RoomPublicView | null>(null);
  const [playerId, setPlayerId] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [isTogglingReady, setIsTogglingReady] = useState(false);
  const [isSelectingCast, setIsSelectingCast] = useState(false);
  const [optimisticCast, setOptimisticCast] = useState<{
    roomCode: string;
    castId: string;
  } | null>(null);
  const [confirmForceStartCode, setConfirmForceStartCode] = useState<
    string | null
  >(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [needsPasscode, setNeedsPasscode] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [showCustomStudio, setShowCustomStudio] = useState(false);
  const [secretRolesOverride, setSecretRolesOverride] = useState<boolean | null>(
    null
  );
  const [joinMuted, setJoinMuted] = useState(false);

  const enteredStageRef = useRef(false);
  const missCountRef = useRef(0);
  const roomRef = useRef<RoomPublicView | null>(room);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const linkTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const forceStartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    roomRef.current = room;
  }, [room]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      if (linkTimerRef.current) clearTimeout(linkTimerRef.current);
      if (forceStartTimerRef.current) clearTimeout(forceStartTimerRef.current);
    };
  }, []);

  const allSummaries = useMemo<StorySummary[]>(() => {
    const customSummaries: StorySummary[] = customStories.map((story) => ({
      id: story.id,
      title: story.title,
      subtitle: story.subtitle,
      theme: story.theme,
      backgroundImage: getStoryBackgroundImage(story),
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
      const enableSecretRoles =
        secretRolesOverride ?? !isCasualTheme(selectedBlueprint.theme);
      const res = await fetch('/api/rooms', {
        method: 'POST',
        headers: getApiHeaders(),
        body: JSON.stringify({
          hostName: trimmedName,
          storyId: selectedBlueprint.id,
          enableSecretRoles,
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

      try {
        window.sessionStorage.setItem(MP_JOIN_MUTED_STORAGE_KEY, '0');
      } catch {
        // ignore storage failures
      }
      enteredStageRef.current = false;
      setHoverStoryId(null);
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

      try {
        window.sessionStorage.setItem(
          MP_JOIN_MUTED_STORAGE_KEY,
          joinMuted ? '1' : '0'
        );
      } catch {
        // ignore storage failures
      }
      enteredStageRef.current = false;
      setHoverStoryId(null);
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

  const handleSelectCastMember = async (castId: string) => {
    if (!room || isSelectingCast) return;
    setError('');
    setOptimisticCast({ roomCode: room.code, castId });
    setIsSelectingCast(true);

    try {
      if (onSelectCast) {
        await onSelectCast(castId);
        return;
      }

      const res = await fetch(
        `/api/rooms/${encodeURIComponent(room.code)}/cast`,
        {
          method: 'POST',
          headers: {
            ...getApiHeaders(),
            'x-ivoice-player': playerId,
          },
          body: JSON.stringify({ castId }),
        }
      );

      if (res.status === 401) {
        clearStoredPasscode();
        setNeedsPasscode(true);
        return;
      }

      if (res.ok) {
        const data = (await res.json()) as { room?: RoomPublicView };
        if (data.room) {
          setRoom(data.room);
        }
      }
      // Graceful fallback while backend Task 2.2 endpoint is pending: keep optimistic selection.
    } catch {
      // Keep optimistic selection usable offline / before Task 2.2 lands.
    } finally {
      setIsSelectingCast(false);
    }
  };

  const handleToggleReady = async () => {
    if (!room || !playerId || isTogglingReady || isStarting) return;
    setError('');
    setNotice('');
    setIsTogglingReady(true);
    await handleUnlockAudio();

    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(room.code)}`, {
        method: 'POST',
        headers: {
          ...getApiHeaders(),
          'x-ivoice-player': playerId,
        },
        body: JSON.stringify({ action: 'ready' }),
      });

      if (res.status === 401) {
        clearStoredPasscode();
        setNeedsPasscode(true);
        setIsTogglingReady(false);
        return;
      }

      const data = (await res.json()) as {
        room?: RoomPublicView;
        error?: string;
      };

      if (!res.ok || !data.room) {
        setError(data.error || 'ไม่สามารถอัปเดตสถานะพร้อมได้');
        setIsTogglingReady(false);
        return;
      }

      setRoom(data.room);
      setIsTogglingReady(false);
      if (data.room.status !== 'lobby' && !enteredStageRef.current) {
        enteredStageRef.current = true;
        onEnterStage(data.room, playerId);
      }
    } catch {
      setError('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ');
      setIsTogglingReady(false);
    }
  };

  const confirmForceStart = Boolean(
    room?.code && confirmForceStartCode === room.code
  );

  const handleForceStartClick = () => {
    if (!room || !playerId || isStarting) return;
    if (confirmForceStartCode !== room.code) {
      const armedCode = room.code;
      setConfirmForceStartCode(armedCode);
      if (forceStartTimerRef.current) clearTimeout(forceStartTimerRef.current);
      forceStartTimerRef.current = setTimeout(() => {
        setConfirmForceStartCode((prev) => (prev === armedCode ? null : prev));
        forceStartTimerRef.current = null;
      }, 5000);
      return;
    }
    if (forceStartTimerRef.current) {
      clearTimeout(forceStartTimerRef.current);
      forceStartTimerRef.current = null;
    }
    setConfirmForceStartCode(null);
    void handleStartRoom();
  };

  const handleLeaveLobby = async () => {
    const leavingCode = room?.code;
    const leavingPlayerId = playerId;
    // Clear local room state first so polling aborts immediately before leave/delete
    setHoverStoryId(null);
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

  const previewStoryId = room?.storyId ?? hoverStoryId ?? selectedStoryId;
  const activeLobbyStory =
    getStoryById(previewStoryId) ??
    customStories.find((s) => s.id === previewStoryId);
  const lobbyBackdrop = getStoryBackgroundImage(activeLobbyStory);
  const selectedTapeThumb = getStoryBackgroundImage(selectedBlueprint);

  const activeStoryIndex = Math.max(
    0,
    allSummaries.findIndex((s) => s.id === selectedBlueprint.id)
  );
  const handleStepStory = (delta: number) => {
    if (allSummaries.length <= 1) return;
    const nextIndex =
      (activeStoryIndex + delta + allSummaries.length) % allSummaries.length;
    setSelectedStoryId(allSummaries[nextIndex].id);
    setHoverStoryId(null);
  };

  const nicknameInputId = initialJoinCode ? 'mp-join-name' : 'mp-host-name';
  const hasValidJoinCode = joinCode.trim().length === 4;
  const effectiveSecretRoles =
    secretRolesOverride ?? !isCasualTheme(selectedBlueprint.theme);

  return (
    <main className="relative flex min-h-dvh w-full flex-col overflow-x-hidden bg-background">
      {lobbyBackdrop && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 bg-cover bg-center opacity-25 transition-[background-image] duration-500"
          style={{ backgroundImage: `url('${lobbyBackdrop}')` }}
        />
      )}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-gradient-to-b from-[#09090B]/88 via-[#09090B]/72 to-[#09090B]/95"
      />
      {options.vhsEffects && (
        <div
          aria-hidden="true"
          className="ivoice-vhs-scanlines pointer-events-none fixed inset-0 z-10 opacity-35"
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

      <section className="relative z-20 mx-auto flex w-full max-w-7xl flex-1 flex-col justify-between gap-4 px-5 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:gap-6 sm:px-10 sm:pt-6 sm:pb-10">
        <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border/50 pb-3">
          <div className="flex items-center gap-2 sm:gap-3">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={room ? () => void handleLeaveLobby() : onBack}
              aria-label={room ? 'ออกจากห้อง' : 'กลับหน้าเมนูหลัก'}
              className="min-h-[44px] px-2 text-xs text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              {room ? 'ออกจากห้อง' : 'กลับเมนู'}
            </Button>
            {room && (
              <h1 className="font-serif text-lg font-semibold tracking-wide text-foreground sm:text-xl">
                ห้องรอเพื่อน
              </h1>
            )}
            <span
              className={`inline-flex items-center gap-2 font-mono text-xs text-muted-foreground ${
                room ? 'hidden border-l border-border/60 pl-3 sm:inline-flex' : ''
              }`}
            >
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full bg-accent"
              />
              Co-op 2–12 คน
            </span>
          </div>

          <VisualModeToggle variant="minimal" />
        </header>

        {room ? (
          /* Waiting Room View — Editorial 12-col Split */
          <div
            key="lobby-waiting"
            className="ivoice-panel-enter grid grid-cols-1 gap-8 pb-2 md:grid-cols-12 md:items-end md:gap-10"
          >
            <div className="flex flex-col gap-5 md:col-span-7">
              <div className="flex flex-col gap-1.5">
                <p className="font-mono text-xs text-muted-foreground">
                  {room.storySubtitle}
                </p>
                <h2 className="font-serif text-3xl font-semibold leading-tight tracking-wide text-foreground sm:text-5xl">
                  {room.storyTitle}
                </h2>
              </div>

              <div className="flex flex-col gap-3 border-y border-border/60 py-4">
                <span className="text-xs text-muted-foreground">
                  รหัสห้องวิทยุ (ส่งให้เพื่อนกรอกเพื่อเข้าร่วม)
                </span>
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <span
                    data-testid="room-code"
                    className="font-mono text-4xl font-semibold tracking-[0.26em] text-foreground tabular-nums sm:text-6xl"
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
                            className="h-4 w-4 text-accent"
                            aria-hidden="true"
                          />
                          คัดลอกแล้ว
                        </>
                      ) : (
                        <>
                          <Copy className="h-4 w-4" aria-hidden="true" />
                          คัดลอกรหัส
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
                            className="h-4 w-4 text-accent"
                            aria-hidden="true"
                          />
                          คัดลอกแล้ว
                        </>
                      ) : (
                        <>
                          <Link2 className="h-4 w-4" aria-hidden="true" />
                          คัดลอกลิงก์
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              </div>

              {(() => {
                const playableCast: PlayableCastMember[] =
                  room.blueprint.playableCast ?? [];
                if (playableCast.length === 0) return null;

                const roomWithCast = room as RoomWithCastView;
                const selfPlayer = room.players.find((p) => p.isSelf);
                const selfName = selfPlayer?.name ?? cleanNickname(nickname);
                const baseAssignments: CastAssignment[] =
                  castAssignmentsOverride ??
                  roomWithCast.castAssignments ??
                  playableCast.map((member) => ({
                    castId: member.id,
                    controller: 'bot' as const,
                    playerName: member.name,
                  }));

                const optimisticCastId =
                  optimisticCast?.roomCode === room.code
                    ? optimisticCast.castId
                    : null;

                const serverSelfCastId =
                  roomWithCast.selfCastId ??
                  baseAssignments.find(
                    (a) =>
                      a.controller === 'human' &&
                      ((playerId && a.playerId === playerId) ||
                        (selfName && a.playerName === selfName))
                  )?.castId ??
                  null;

                const activeSelfCastId = optimisticCastId ?? serverSelfCastId;

                const nodeLabelById = new Map(
                  (room.blueprint.initialWorldState.sceneMap?.nodes ?? []).map(
                    (n) => [n.id, n.label]
                  )
                );

                return (
                  <section
                    aria-label="เลือกตัวละคร"
                    data-testid="cast-picker"
                    className="flex flex-col gap-2.5 border-t border-border/60 pt-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-medium text-foreground">
                        เลือกตัวละคร
                      </h3>
                      <span className="text-[11px] text-muted-foreground">
                        ช่องที่ว่างบอทจะเล่นแทนอัตโนมัติ
                      </span>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {playableCast.map((member) => {
                        const assignment = baseAssignments.find(
                          (a) => a.castId === member.id
                        );
                        const isSelfChoice = activeSelfCastId === member.id;
                        const isAssignedToSelfOnServer =
                          assignment?.controller === 'human' &&
                          ((playerId && assignment.playerId === playerId) ||
                            (selfName && assignment.playerName === selfName) ||
                            roomWithCast.selfCastId === member.id);
                        const isTakenByOther =
                          !isSelfChoice &&
                          assignment?.controller === 'human' &&
                          !isAssignedToSelfOnServer;
                        const startLabel =
                          nodeLabelById.get(member.startingNodeId) ??
                          member.startingNodeId;

                        return (
                          <button
                            key={member.id}
                            type="button"
                            disabled={isTakenByOther || isSelectingCast}
                            aria-pressed={isSelfChoice}
                            data-testid={`cast-card-${member.id}`}
                            onClick={() => void handleSelectCastMember(member.id)}
                            className={`flex min-h-[44px] flex-col gap-1.5 rounded-[2px] border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                              isSelfChoice
                                ? 'border-accent bg-accent/10'
                                : isTakenByOther
                                  ? 'cursor-not-allowed border-border/50 bg-zinc-950/60 opacity-70'
                                  : 'border-border bg-card hover:border-zinc-500'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-sm font-semibold text-foreground">
                                    {member.name}
                                  </span>
                                  <span className="text-[11px] text-muted-foreground">
                                    {BOT_ARCHETYPE_LABELS[member.archetype]}
                                  </span>
                                </div>
                                <p className="text-xs text-muted-foreground">
                                  {member.title}
                                </p>
                              </div>
                              {isSelfChoice ? (
                                <Badge variant="crimson" className="shrink-0">
                                  คุณ
                                </Badge>
                              ) : isTakenByOther ? (
                                <Badge variant="spotlight" className="shrink-0">
                                  คนเล่น · {assignment?.playerName}
                                </Badge>
                              ) : (
                                <Badge variant="muted" className="shrink-0">
                                  บอท
                                </Badge>
                              )}
                            </div>
                            <p className="line-clamp-2 text-xs leading-relaxed text-zinc-300">
                              {member.personality}
                            </p>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
                              <span>จุดเกิด: {startLabel}</span>
                              {member.startingItems.length > 0 && (
                                <span>
                                  ของ: {member.startingItems.join(', ')}
                                </span>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                );
              })()}

              {!audioUnlocked && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => void handleUnlockAudio()}
                  className="min-h-[44px] w-fit justify-start px-2 text-xs text-muted-foreground hover:text-foreground"
                >
                  <Headphones
                    className="h-4 w-4 text-accent"
                    aria-hidden="true"
                  />
                  แตะเพื่อเตรียมระบบเสียงให้พร้อมเล่นทันที
                </Button>
              )}

              {notice && <p className="text-xs text-muted-foreground">{notice}</p>}
              {error && (
                <p role="alert" className="text-xs text-red-400">
                  {error}
                </p>
              )}

              {(() => {
                const lobbyReadyCount = room.lobbyReadyCount ?? 0;
                const selfLobbyReady = Boolean(room.selfLobbyReady);
                const readyLabel = isTogglingReady
                  ? 'กำลังอัปเดตสถานะ...'
                  : selfLobbyReady
                    ? room.players.length >= 2
                      ? `พร้อมแล้ว (${lobbyReadyCount}/${room.players.length}) · กดเพื่อยกเลิก`
                      : 'พร้อมแล้ว · รอเพื่อนเข้าห้อง'
                    : room.players.length >= 2
                      ? `พร้อมแล้ว (${lobbyReadyCount}/${room.players.length})`
                      : 'พร้อมแล้ว';
                return (
                  <div className="flex flex-col gap-2">
                    <Button
                      type="button"
                      variant={selfLobbyReady ? 'secondary' : 'default'}
                      className="h-12 min-h-[48px] w-full sm:w-auto sm:min-w-[240px] sm:self-start"
                      disabled={isTogglingReady || isStarting}
                      onClick={() => void handleToggleReady()}
                    >
                      <Play className="h-4 w-4" aria-hidden="true" />
                      {readyLabel}
                    </Button>
                    {room.players.length >= 2 ? (
                      <>
                        <p className="text-xs text-muted-foreground">
                          เมื่อทุกคนในห้องกดพร้อมแล้ว เกมจะเริ่มอัตโนมัติ
                        </p>
                        {lobbyReadyCount >= 1 &&
                          lobbyReadyCount < room.players.length && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={isStarting}
                              onClick={handleForceStartClick}
                              className={`min-h-[44px] self-start rounded-[2px] border text-xs ${
                                confirmForceStart
                                  ? 'border-amber-500/60 bg-amber-500/10 text-amber-200 hover:bg-amber-500/15'
                                  : 'border-border/70 text-muted-foreground hover:text-foreground'
                              }`}
                            >
                              {isStarting
                                ? 'กำลังเริ่มเล่นพร้อมกัน...'
                                : confirmForceStart
                                  ? 'กดอีกครั้งเพื่อเริ่มทั้งห้องทันที'
                                  : `เริ่มเลยโดยไม่รอคนอื่น (${lobbyReadyCount}/${room.players.length})`}
                            </Button>
                          )}
                      </>
                    ) : (
                      <>
                        <p className="text-xs text-muted-foreground">
                          ส่งรหัส {room.code} ให้เพื่อนเข้าร่วม (สูงสุด {room.maxPlayers} คน)
                          {room.enableSecretRoles !== false
                            ? ' — บทบาทลับจะสุ่มแจกเมื่อมีผู้เล่นตั้งแต่ 2 คนขึ้นไป'
                            : ''}
                          {' '}หรือกดเริ่มเล่นคนเดียวได้เลย
                        </p>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={isStarting}
                          onClick={() => void handleStartRoom()}
                          className="min-h-[44px] self-start rounded-[2px] border border-border/70 text-xs text-muted-foreground hover:text-foreground"
                        >
                          {isStarting ? 'กำลังเริ่ม...' : 'เริ่มเล่นคนเดียว'}
                        </Button>
                      </>
                    )}
                  </div>
                );
              })()}
            </div>

            <div className="flex flex-col gap-3 md:col-span-5">
              <div className="flex items-center justify-between border-b border-border/60 pb-2">
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Users className="h-4 w-4" aria-hidden="true" />
                  <span>สมาชิกในห้อง</span>
                </div>
                <Badge variant="spotlight">
                  {room.players.length}/{room.maxPlayers} คน
                </Badge>
              </div>
              <ul className="flex flex-col divide-y divide-border/50">
                {room.players.map((p) => (
                  <li
                    key={p.publicId}
                    className="flex items-center justify-between py-3 text-sm"
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          p.isLobbyReady ? 'bg-accent' : 'bg-zinc-600'
                        }`}
                        aria-hidden="true"
                      />
                      <span className="text-foreground">{p.name}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {p.isSelf && <Badge variant="muted">คุณ</Badge>}
                      {p.isLobbyReady && <Badge variant="spotlight">พร้อม</Badge>}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ) : (
          /* Single-Screen Co-op Room Hub: Shared Nickname + Side-by-Side Create / Join */
          <div
            key="lobby-hub"
            className="ivoice-panel-enter flex flex-col gap-6 pb-2"
          >
            {/* Identity Header + Single Shared Nickname */}
            <div className="flex max-w-md flex-col gap-4">
              <h1 className="font-serif text-4xl font-semibold leading-none tracking-wide text-foreground sm:text-5xl">
                เล่นกับเพื่อน
              </h1>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor={nicknameInputId}
                  className="text-xs text-muted-foreground"
                >
                  ชื่อเล่นของคุณ (ใช้ทั้งสร้างห้องและเข้าห้อง)
                </label>
                <Input
                  id={nicknameInputId}
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  maxLength={24}
                  placeholder="เช่น นัท, พิม, ก้อง"
                  disabled={isSubmitting}
                  className="h-12 min-h-[48px] bg-[#0E0E10]/90"
                  required
                />
              </div>

              {notice && <p className="text-xs text-muted-foreground">{notice}</p>}
              {error && (
                <p role="alert" className="text-xs text-red-400">
                  {error}
                </p>
              )}
            </div>

            {/* Dual-Action Split: Left = Create Room + Compact Tape Picker, Right = Join by Code */}
            <div className="grid grid-cols-1 gap-6 border-t border-border/60 pt-6 md:grid-cols-12 md:gap-0">
              <form
                onSubmit={(e) => void handleCreateRoom(e)}
                className="flex flex-col gap-4 md:col-span-7 md:pr-8"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-serif text-xl font-semibold tracking-wide text-foreground sm:text-2xl">
                    สร้างห้องใหม่
                  </h2>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-expanded={showCustomStudio}
                    onClick={() => {
                      setShowCustomStudio((v) => {
                        const next = !v;
                        if (next) setShowTapePicker(false);
                        return next;
                      });
                    }}
                    className="min-h-[44px] px-2 text-xs text-muted-foreground hover:text-foreground"
                  >
                    {showCustomStudio ? (
                      <Minus className="h-4 w-4 text-accent" aria-hidden="true" />
                    ) : (
                      <Plus className="h-4 w-4 text-accent" aria-hidden="true" />
                    )}
                    <span>สร้างตอน Custom</span>
                  </Button>
                </div>

                {/* Compact Selected-Tape Row */}
                <div className="flex flex-col gap-2 rounded-[2px] border border-border/80 bg-[#0E0E10]/85 p-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <div
                      aria-hidden="true"
                      className="h-[50px] w-[88px] shrink-0 rounded-[2px] border border-border/60 bg-[#111114] bg-cover bg-center"
                      style={
                        selectedTapeThumb
                          ? { backgroundImage: `url('${selectedTapeThumb}')` }
                          : undefined
                      }
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-foreground">
                        {selectedBlueprint.title}
                      </p>
                      <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground tabular-nums">
                        {selectedBlueprint.openingTurn.clockTime}
                        {selectedBlueprint.theme
                          ? ` · ${STORY_THEME_LABELS[selectedBlueprint.theme]}`
                          : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center justify-between gap-0.5 border-t border-border/50 pt-1.5 sm:justify-end sm:border-t-0 sm:pt-0">
                    {allSummaries.length > 1 ? (
                      <div className="flex items-center gap-0.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label="ตลับก่อนหน้า"
                          onClick={() => handleStepStory(-1)}
                          className="min-h-[44px] min-w-[44px] text-muted-foreground hover:text-foreground"
                        >
                          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label="ตลับถัดไป"
                          onClick={() => handleStepStory(1)}
                          className="min-h-[44px] min-w-[44px] text-muted-foreground hover:text-foreground"
                        >
                          <ChevronRight className="h-4 w-4" aria-hidden="true" />
                        </Button>
                      </div>
                    ) : (
                      <span />
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-expanded={showTapePicker}
                      onClick={() => {
                        setShowTapePicker((v) => {
                          const next = !v;
                          if (next) setShowCustomStudio(false);
                          return next;
                        });
                      }}
                      className="min-h-[44px] px-2.5 text-xs text-muted-foreground hover:text-foreground"
                    >
                      <span>เปลี่ยนตอน</span>
                      {showTapePicker ? (
                        <ChevronUp className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-4 w-4" aria-hidden="true" />
                      )}
                    </Button>
                  </div>
                </div>

                {showTapePicker && (
                  <div className="max-h-[220px] overflow-y-auto rounded-[2px] border border-border/80 bg-[#060607]/95 p-2">
                    <StorySelector
                      hideHeading
                      compact
                      stories={allSummaries}
                      selectedId={selectedBlueprint.id}
                      onSelect={(id) => {
                        setSelectedStoryId(id);
                        setHoverStoryId(null);
                        setShowTapePicker(false);
                      }}
                      onHover={setHoverStoryId}
                    />
                  </div>
                )}

                {showCustomStudio && (
                  <div className="rounded-[2px] border border-border/80 bg-[#060607]/95 p-4">
                    <CustomEpisodeStudio
                      coopActionLabel="เลือกตอนนี้สำหรับสร้างห้อง Co-op"
                      onGenerated={(bp) => {
                        setSelectedStoryId(bp.id);
                      }}
                      onPlayCoop={(bp) => {
                        setSelectedStoryId(bp.id);
                        setShowCustomStudio(false);
                        setNotice(
                          `เลือกตอน “${bp.title}” แล้ว — กด "สร้างห้อง" ด้านล่างได้เลย`
                        );
                      }}
                      onUnauthorized={() => setNeedsPasscode(true)}
                    />
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-[2px] border border-border/70 bg-[#0E0E10]/85 px-3 py-2">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-foreground">
                      {isCasualTheme(selectedBlueprint.theme)
                        ? 'เปิดโหมดตัวป่วนลับ (Chaos Agent)'
                        : 'บทบาทลับ (หนอนบ่อนไส้ 1 คน)'}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {effectiveSecretRoles
                        ? 'เปิด — สุ่ม 1 คนแอบปั่นเรื่องและโหวตจับผิดตอนท้าย'
                        : 'ปิด — ทุกคนช่วยกันเล่นและสร้างเรื่องไปด้วยกัน'}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={effectiveSecretRoles}
                    aria-label="เปิดหรือปิดระบบบทบาทลับ"
                    onClick={() =>
                      setSecretRolesOverride(!effectiveSecretRoles)
                    }
                    className={`inline-flex min-h-[44px] min-w-[52px] shrink-0 cursor-pointer items-center justify-center rounded-[2px] border px-2.5 font-mono text-xs transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      effectiveSecretRoles
                        ? 'border-accent bg-accent/20 text-foreground'
                        : 'border-border bg-card text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {effectiveSecretRoles ? 'เปิด' : 'ปิด'}
                  </button>
                </div>

                <Button
                  type="submit"
                  variant={hasValidJoinCode ? 'secondary' : 'default'}
                  className="h-12 min-h-[48px] w-full sm:w-auto sm:min-w-[200px] sm:self-start"
                  disabled={isSubmitting || !cleanNickname(nickname)}
                >
                  {isSubmitting ? 'กำลังสร้างห้อง...' : 'สร้างห้อง'}
                </Button>
              </form>

              <form
                onSubmit={(e) => void handleJoinRoom(e)}
                className="flex flex-col justify-between gap-4 border-t border-border/60 pt-6 md:col-span-5 md:border-t-0 md:border-l md:pt-0 md:pl-8"
              >
                <div className="flex flex-col gap-4">
                  <h2 className="font-serif text-xl font-semibold tracking-wide text-foreground sm:text-2xl">
                    เข้าห้องด้วยรหัส
                  </h2>

                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="mp-join-code"
                      className="text-xs text-muted-foreground"
                    >
                      รหัสห้อง 4 ตัวอักษรจากเพื่อน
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
                      className={`h-12 min-h-[48px] bg-[#0E0E10]/90 text-base placeholder:font-sans placeholder:tracking-normal placeholder:normal-case ${
                        joinCode.length > 0
                          ? 'font-mono tracking-[0.28em] uppercase'
                          : 'font-sans tracking-normal'
                      }`}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-[2px] border border-border/70 bg-[#0E0E10]/85 px-3 py-2">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-foreground">
                      ปิดเสียงเครื่องนี้ (ฟังจากจอหลัก)
                    </p>
                    <p className="text-xs text-muted-foreground">
                      แนะนำเมื่อเล่นบนเวทีหรือนั่งวงเดียวกัน เพื่อไม่ให้เสียงพากย์ก้องตีกัน
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={joinMuted}
                    aria-label="ปิดเสียงเครื่องนี้เพื่อฟังจากจอหลัก"
                    onClick={() => setJoinMuted((v) => !v)}
                    className={`inline-flex min-h-[44px] min-w-[52px] shrink-0 cursor-pointer items-center justify-center rounded-[2px] border px-2.5 font-mono text-xs transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      joinMuted
                        ? 'border-accent bg-accent/20 text-foreground'
                        : 'border-border bg-card text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {joinMuted ? 'เปิด' : 'ปิด'}
                  </button>
                </div>

                <Button
                  type="submit"
                  variant={hasValidJoinCode ? 'default' : 'secondary'}
                  className="h-12 min-h-[48px] w-full sm:w-auto sm:min-w-[200px] sm:self-start"
                  disabled={
                    isSubmitting ||
                    !cleanNickname(nickname) ||
                    !hasValidJoinCode
                  }
                >
                  {isSubmitting ? 'กำลังเข้าห้อง...' : 'เข้าร่วมห้อง'}
                </Button>
              </form>
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
