'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Headphones,
  Link2,
  Play,
  Users,
} from 'lucide-react';
import { PasscodePrompt } from '@/components/PasscodePrompt';
import { StorySelector } from '@/components/StorySelector';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { RoomPublicView } from '@/lib/multiplayer/types';
import { clearStoredPasscode, getApiHeaders } from '@/lib/security/client-auth';
import { copyText } from '@/lib/share';
import { useCustomStories } from '@/lib/storage/progress';
import {
  getStoryById,
  listStorySummaries,
  STORIES,
  type StorySummary,
} from '@/stories/registry';

const BUILTIN_SUMMARIES = listStorySummaries();
const POLL_INTERVAL_MS = 2000;
const MAX_CONSECUTIVE_404 = 3;
const MP_NAME_STORAGE_KEY = 'ivoice:mp-name';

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

export function MultiplayerLobby({
  initialStoryId,
  initialJoinCode = '',
  onBack,
  onUnlockAudio,
  onEnterStage,
}: {
  initialStoryId: string;
  initialJoinCode?: string;
  onBack: () => void;
  onUnlockAudio: () => Promise<void>;
  onEnterStage: (room: RoomPublicView, playerId: string) => void;
}) {
  const customStories = useCustomStories();
  const [tab, setTab] = useState<'create' | 'join'>(
    initialJoinCode ? 'join' : 'create'
  );
  const [selectedStoryId, setSelectedStoryId] = useState(initialStoryId);
  const [nickname, setNickname] = useState(getSavedNickname);
  const [joinCode, setJoinCode] = useState(initialJoinCode.toUpperCase());
  const [room, setRoom] = useState<RoomPublicView | null>(null);
  const [playerId, setPlayerId] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [error, setError] = useState('');
  const [needsPasscode, setNeedsPasscode] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [audioUnlocked, setAudioUnlocked] = useState(false);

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
    missCountRef.current = 0;

    const poll = async () => {
      try {
        const res = await fetch(`/api/rooms/${encodeURIComponent(roomCode)}`, {
          headers: {
            ...getApiHeaders(),
            'x-ivoice-player': playerId,
          },
          cache: 'no-store',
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
    const trimmedName = nickname.trim();
    if (!trimmedName || isSubmitting) return;

    setError('');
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
    const trimmedName = nickname.trim();
    const cleanedCode = joinCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!trimmedName || cleanedCode.length !== 4 || isSubmitting) return;

    setError('');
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
    if (room && playerId) {
      try {
        await fetch(`/api/rooms/${encodeURIComponent(room.code)}`, {
          method: 'POST',
          headers: {
            ...getApiHeaders(),
            'x-ivoice-player': playerId,
          },
          body: JSON.stringify({ action: 'leave' }),
        });
      } catch {
        // ignore leave failure
      }
    }
    setRoom(null);
    setPlayerId('');
    setError('');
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

  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-6 py-12">
      {needsPasscode && (
        <PasscodePrompt
          onSubmit={() => {
            setNeedsPasscode(false);
            setError('บันทึกรหัสผ่านแล้ว กรุณากดยืนยันอีกครั้ง');
          }}
          onCancel={() => setNeedsPasscode(false)}
        />
      )}

      <section className="flex flex-col gap-6">
        <div className="flex items-center justify-between border-b border-zinc-900 pb-3">
          <div className="flex items-center gap-2 font-mono text-xs text-muted-foreground">
            <span className="h-1.5 w-1.5 rounded-full bg-red-700" />
            <span>CO-OP ROOM · 2–4 PLAYERS</span>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={room ? () => void handleLeaveLobby() : onBack}
            className="text-xs text-muted-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {room ? 'ออกจากห้อง' : 'กลับเมนู'}
          </Button>
        </div>

        {room ? (
          /* Waiting Room View */
          <div className="flex flex-col gap-6">
            <div className="flex flex-col gap-3 rounded-md border border-border bg-card p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">
                  รหัสห้อง (ส่งให้เพื่อนกรอกเพื่อเข้าร่วม)
                </span>
                <Badge variant="crimson">
                  {room.players.length}/{room.maxPlayers} คน
                </Badge>
              </div>

              <div className="flex items-center justify-between gap-3 border-t border-zinc-900 pt-3">
                <span
                  data-testid="room-code"
                  className="font-mono text-3xl font-semibold tracking-[0.25em] text-foreground"
                >
                  {room.code}
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleCopyCode()}
                  >
                    {copiedCode ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-red-400" />
                        คัดลอกแล้ว
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        รหัส
                      </>
                    )}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleCopyInviteLink()}
                  >
                    {copiedLink ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-red-400" />
                        คัดลอกแล้ว
                      </>
                    ) : (
                      <>
                        <Link2 className="h-3.5 w-3.5" />
                        ลิงก์
                      </>
                    )}
                  </Button>
                </div>
              </div>
            </div>

            <div className="border-l border-red-700 pl-3">
              <p className="text-sm font-medium text-foreground">
                {room.storyTitle}
              </p>
              <p className="mt-0.5 font-mono text-xs text-muted-foreground">
                {room.storySubtitle}
              </p>
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Users className="h-3.5 w-3.5" aria-hidden="true" />
                <span>สมาชิกในห้อง</span>
              </div>
              <ul className="flex flex-col divide-y divide-zinc-900 rounded-md border border-border bg-card">
                {room.players.map((p) => (
                  <li
                    key={p.publicId}
                    className="flex items-center justify-between px-3 py-2.5 text-sm"
                  >
                    <div className="flex items-center gap-2">
                      <span className="h-1.5 w-1.5 rounded-full bg-red-600" />
                      <span className="text-foreground">{p.name}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {p.isSelf && <Badge variant="muted">คุณ</Badge>}
                      {p.isHost && <Badge variant="crimson">เจ้าของห้อง</Badge>}
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            {!audioUnlocked && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void handleUnlockAudio()}
                className="justify-start text-xs"
              >
                <Headphones className="h-3.5 w-3.5 text-red-400" />
                แตะเพื่อเตรียมระบบเสียงให้พร้อมเล่นทันที
              </Button>
            )}

            {error && <p className="text-xs text-red-400">{error}</p>}

            {room.isHost ? (
              <div className="flex flex-col gap-2">
                <Button
                  type="button"
                  variant="default"
                  size="lg"
                  disabled={isStarting}
                  onClick={() => void handleStartRoom()}
                >
                  <Play className="h-4 w-4" />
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
          <div className="flex flex-col gap-6">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-foreground">
                เล่นกับเพื่อนพร้อมกัน
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                ฟังเทปพร้อมกัน 2–4 คน พูดหรือพิมพ์การกระทำของแต่ละคนในเทิร์นเดียว
                แล้วให้ AI ร้อยเรียงผลลัพธ์ของทุกคนเข้าด้วยกัน
              </p>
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
                }}
                className={`cursor-pointer border-b-2 pb-2.5 text-sm font-medium transition-colors duration-150 ${
                  tab === 'create'
                    ? 'border-red-700 text-foreground'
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
                }}
                className={`cursor-pointer border-b-2 pb-2.5 text-sm font-medium transition-colors duration-150 ${
                  tab === 'join'
                    ? 'border-red-700 text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground'
                }`}
              >
                เข้าห้องด้วยรหัส
              </button>
            </div>

            {tab === 'create' ? (
              <form
                onSubmit={(e) => void handleCreateRoom(e)}
                className="flex flex-col gap-5"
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
                    required
                  />
                </div>

                <StorySelector
                  stories={allSummaries}
                  selectedId={selectedBlueprint.id}
                  onSelect={setSelectedStoryId}
                />

                {error && <p className="text-xs text-red-400">{error}</p>}

                <Button
                  type="submit"
                  variant="default"
                  size="lg"
                  disabled={isSubmitting || !nickname.trim()}
                >
                  {isSubmitting ? 'กำลังสร้างห้อง...' : 'สร้างห้อง'}
                </Button>
              </form>
            ) : (
              <form
                onSubmit={(e) => void handleJoinRoom(e)}
                className="flex flex-col gap-5"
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
                    className="font-mono text-base tracking-[0.25em] uppercase"
                  />
                </div>

                {error && <p className="text-xs text-red-400">{error}</p>}

                <Button
                  type="submit"
                  variant="default"
                  size="lg"
                  disabled={
                    isSubmitting ||
                    !nickname.trim() ||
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
