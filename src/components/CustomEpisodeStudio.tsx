'use client';

import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Mic,
  MicOff,
  Play,
  RefreshCw,
  Users,
} from 'lucide-react';
import { useVoiceInput } from '@/components/stage/useVoiceInput';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { HorrorAudioEngine } from '@/lib/audio/soundscape';
import { clearStoredPasscode, getApiHeaders } from '@/lib/security/client-auth';
import { saveCustomStory } from '@/lib/storage/progress';
import { STORY_THEME_LABELS } from '@/stories/registry';
import type { StoryBlueprint, StoryTheme } from '@/stories/types';

const THEME_OPTIONS: Array<{ id: StoryTheme | 'auto'; label: string }> = [
  { id: 'auto', label: 'ให้ AI เลือก' },
  ...(Object.entries(STORY_THEME_LABELS) as Array<[StoryTheme, string]>).map(
    ([id, label]) => ({ id, label })
  ),
];

const DURATION_OPTIONS: Array<5 | 10 | 15 | 20> = [5, 10, 15, 20];
const MAX_PROMPT_LENGTH = 4000;

const STARTER_IDEA_CHIPS: Array<{
  label: string;
  theme: StoryTheme;
  prompt: string;
}> = [
  {
    label: 'เกิดใหม่ต่างโลก',
    theme: 'fantasy-isekai',
    prompt:
      'เกิดใหม่ต่างโลกในฐานะผู้กล้าสายป่วนที่มีสกิลสุดแปลก ต้องรวมตี้บุกปราสาทจอมมารก่อนเที่ยง',
  },
  {
    label: 'รักวุ่นวัยเรียน',
    theme: 'romcom-drama',
    prompt:
      'แอบชอบรุ่นพี่ประธานนักเรียน แต่ดันเผลอส่งแชทสารภาพรักผิดกลุ่มเข้าแชทรวมทั้งโรงเรียน',
  },
  {
    label: 'ดราม่าหักมุม',
    theme: 'romcom-drama',
    prompt:
      'งานเลี้ยงรุ่น 10 ปีที่เพื่อนรักสมัยมัธยมกลับมาพร้อมความลับที่เปลี่ยนชีวิตทุกคนในโต๊ะ',
  },
  {
    label: 'กาวระดับ Roblox',
    theme: 'chaos-meme',
    prompt:
      'ติดอยู่ในเซิร์ฟเวอร์ Roblox สุดปั่นที่มีบอสสกิบิดี้กับลุงขายหมูปิ้งคุมกฎฟิสิกส์เพี้ยนๆ',
  },
];

export interface CustomEpisodeStudioProps {
  /** Called after the user confirms playing solo from the preview card */
  onPlaySolo?: (blueprint: StoryBlueprint) => void;
  /** Called after the user chooses to launch/use the generated episode in Co-op */
  onPlayCoop?: (blueprint: StoryBlueprint) => void;
  /** Called immediately when a blueprint is generated & saved to localStorage */
  onGenerated?: (blueprint: StoryBlueprint) => void;
  /** Called when the API returns 401 and passcode prompt should open */
  onUnauthorized?: () => void;
  onUiClick?: (type: 'hover' | 'select' | 'back') => void;
  /** Label override for Co-op button (e.g. inside MultiplayerLobby) */
  coopActionLabel?: string;
}

interface GeneratedPreview {
  blueprint: StoryBlueprint;
  mode: 'gemini' | 'demo';
  fallbackReason?: string;
}

export function CustomEpisodeStudio({
  onPlaySolo,
  onPlayCoop,
  onGenerated,
  onUnauthorized,
  onUiClick,
  coopActionLabel = 'เปิดห้อง Co-op ด้วยตอนนี้',
}: CustomEpisodeStudioProps) {
  const [prompt, setPrompt] = useState('');
  const [theme, setTheme] = useState<StoryTheme | 'auto'>('auto');
  const [customTheme, setCustomTheme] = useState('');
  const [durationMinutes, setDurationMinutes] = useState<5 | 10 | 15 | 20>(15);
  const [enableCompanion, setEnableCompanion] = useState(true);
  const [companionName, setCompanionName] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [mintName, setMintName] = useState('');
  const [knightName, setKnightName] = useState('');
  const [inventoryText, setInventoryText] = useState('');
  const [specialRule, setSpecialRule] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<GeneratedPreview | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const nullEngineRef = useRef<HorrorAudioEngine | null>(null);

  const {
    micSupported,
    isListening,
    isTranscribing,
    micError,
    toggleListening,
  } = useVoiceInput({
    engineRef: nullEngineRef,
    disabled: isGenerating,
    spacePttEnabled: false,
    echoGuardMs: 0,
    onTranscript: (spoken) => {
      setPrompt(spoken);
      setError('');
    },
  });

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const handleToggleMic = () => {
    onUiClick?.('select');
    toggleListening();
  };

  const handleGenerate = async () => {
    const trimmed = prompt.trim();
    if (trimmed.length < 2 || isGenerating) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setError('');
    setIsGenerating(true);

    const startingInventory = inventoryText
      .split(/[,،\n]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 6);

    try {
      const res = await fetch('/api/story/generate', {
        method: 'POST',
        headers: getApiHeaders(),
        body: JSON.stringify({
          prompt: trimmed,
          ...(theme !== 'auto' ? { theme } : {}),
          ...(theme === 'custom' && customTheme.trim()
            ? { customTheme: customTheme.trim() }
            : {}),
          durationMinutes,
          enableCompanion,
          ...(enableCompanion && companionName.trim()
            ? { companionName: companionName.trim() }
            : {}),
          ...(mintName.trim() ? { mintName: mintName.trim() } : {}),
          ...(knightName.trim() ? { knightName: knightName.trim() } : {}),
          ...(startingInventory.length > 0 ? { startingInventory } : {}),
          ...(specialRule.trim() ? { specialRule: specialRule.trim() } : {}),
        }),
        signal: controller.signal,
      });

      if (controller.signal.aborted) return;

      if (res.status === 401) {
        clearStoredPasscode();
        setIsGenerating(false);
        onUnauthorized?.();
        return;
      }

      const data = (await res.json()) as {
        blueprint?: StoryBlueprint;
        mode?: 'gemini' | 'demo';
        fallbackReason?: string;
        error?: string;
      };

      if (controller.signal.aborted) return;

      if (!res.ok || !data.blueprint) {
        setError(data.error || 'ไม่สามารถสร้างเรื่องใหม่ได้');
        setIsGenerating(false);
        return;
      }

      saveCustomStory(data.blueprint);
      onGenerated?.(data.blueprint);
      setPreview({
        blueprint: data.blueprint,
        mode: data.mode ?? 'demo',
        fallbackReason: data.fallbackReason,
      });
      setIsGenerating(false);
    } catch (err) {
      if (
        controller.signal.aborted ||
        (err instanceof Error && err.name === 'AbortError')
      ) {
        return;
      }
      setError('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ กรุณาลองใหม่');
      setIsGenerating(false);
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    }
  };

  if (preview) {
    const bp = preview.blueprint;
    const isAi = preview.mode === 'gemini';
    const themeLabel =
      bp.theme === 'custom' && bp.customTheme
        ? bp.customTheme
        : bp.theme
          ? STORY_THEME_LABELS[bp.theme]
          : null;
    const companionLabel = bp.companionMode?.enabled ? bp.companionMode.name : null;
    const mapNodeCount = bp.initialWorldState.sceneMap?.nodes.length ?? 0;

    return (
      <div
        role="region"
        aria-label="พรีวิวตอนที่สร้าง"
        className="ivoice-popover-enter flex flex-col gap-3 rounded-[2px] border border-border bg-card p-4 text-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-2">
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 break-words text-sm font-semibold text-zinc-100">
              {bp.title}
            </p>
            <p className="font-mono text-xs text-muted-foreground">
              {bp.subtitle}
              {themeLabel ? ` · ${themeLabel}` : ''}
            </p>
          </div>
          {isAi ? (
            <Badge
              variant="muted"
              className="border-zinc-700 bg-zinc-900 text-zinc-200"
            >
              AI Generated
            </Badge>
          ) : (
            <Badge
              variant="crimson"
              className="border-red-900/60 bg-red-950/30 text-red-300"
            >
              Demo Fallback
            </Badge>
          )}
        </div>

        {(companionLabel || mapNodeCount > 0) && (
          <div className="flex flex-wrap items-center gap-2">
            {companionLabel && (
              <Badge variant="spotlight">คู่หู: {companionLabel}</Badge>
            )}
            {mapNodeCount > 0 && (
              <Badge variant="default">
                แผนที่เรียลไทม์ · {mapNodeCount} จุด
              </Badge>
            )}
          </div>
        )}

        {!isAi && (
          <p className="rounded border border-red-900/60 bg-red-950/25 px-2.5 py-2 text-xs leading-relaxed text-zinc-200">
            ระบบ AI สร้างไม่สำเร็จชั่วคราว จึงใช้โครงเรื่องสำรองแทน (
            {preview.fallbackReason === 'missing_api_key'
              ? 'ยังไม่ได้ตั้งค่า API Key'
              : 'ลองกด "สร้างใหม่ด้วย AI" อีกครั้ง'}
            )
          </p>
        )}

        <p className="leading-relaxed text-zinc-300">{bp.premise}</p>

        {bp.goal && (
          <div className="border-l-2 border-accent pl-2.5 text-zinc-300">
            <span className="font-medium text-zinc-100">เป้าหมาย: </span>
            {bp.goal}
          </div>
        )}

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="rounded border border-border bg-card/70 p-2">
            <p className="mb-1 font-medium text-zinc-200">ตัวละครหลัก</p>
            <p className="text-muted-foreground">
              {bp.cast.mint.name} ({bp.cast.mint.role})
            </p>
            <p className="text-muted-foreground">
              {bp.cast.knight.name} ({bp.cast.knight.role})
            </p>
          </div>
          <div className="rounded border border-border bg-card/70 p-2">
            <p className="mb-1 font-medium text-zinc-200">
              ของติดตัว ({bp.initialWorldState.minutesLeft} นาที)
            </p>
            <div className="flex flex-wrap gap-1">
              {bp.initialWorldState.inventory.map((item, idx) => (
                <span
                  key={`${item}-${idx}`}
                  className="rounded border border-border bg-zinc-950 px-1.5 py-0.5 text-zinc-300"
                >
                  {item}
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-2 pt-1">
          {onPlaySolo && (
            <Button
              type="button"
              variant="default"
              size="sm"
              className="min-h-[44px] w-full"
              onClick={() => {
                onUiClick?.('select');
                onPlaySolo(bp);
              }}
            >
              <Play className="h-4 w-4" aria-hidden="true" />
              เริ่มเล่นเดี่ยว
            </Button>
          )}
          {onPlayCoop && (
            <Button
              type="button"
              variant={onPlaySolo ? 'secondary' : 'default'}
              size="sm"
              className="min-h-[44px] w-full"
              onClick={() => {
                onUiClick?.('select');
                onPlayCoop(bp);
              }}
            >
              <Users className="h-4 w-4" aria-hidden="true" />
              {coopActionLabel}
            </Button>
          )}
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={isGenerating}
              className="min-h-[44px] flex-1 border border-border text-xs text-muted-foreground hover:text-foreground"
              onClick={() => {
                onUiClick?.('select');
                void handleGenerate();
              }}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              {isGenerating ? 'กำลังสร้างใหม่...' : 'สร้างใหม่ด้วย AI'}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-h-[44px] flex-1 border border-border text-xs text-muted-foreground hover:text-foreground"
              onClick={() => {
                onUiClick?.('back');
                setPreview(null);
              }}
            >
              แก้ไอเดีย
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="ivoice-popover-enter flex flex-col gap-3.5 rounded-[2px] border border-border bg-card p-4 sm:p-5">
      {/* Main Idea Input (Multi-line for rich creative prompts) */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-start gap-2">
          <textarea
            value={prompt}
            onChange={(e) => {
              setPrompt(e.target.value);
              if (error) setError('');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                void handleGenerate();
              }
            }}
            rows={3}
            maxLength={MAX_PROMPT_LENGTH}
            placeholder="พิมพ์ไอเดียหรือพล็อตเรื่องยาวๆ ได้เลย เช่น เกิดใหม่เป็นสไลม์ในโรงเรียนเวทมนตร์, จีบรุ่นพี่ตอนกินชาบู, ลุงข้างบ้านบุกเซิร์ฟ Roblox..."
            disabled={isGenerating}
            aria-label="ธีมเรื่องใหม่"
            className="min-h-[84px] w-full resize-y rounded-[2px] border border-zinc-800 bg-transparent px-3 py-2 text-xs leading-relaxed text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
          />
          {micSupported && (
            <Button
              type="button"
              variant="secondary"
              size="icon"
              disabled={isGenerating || isTranscribing}
              onClick={handleToggleMic}
              aria-label="พูดธีมเรื่องใหม่"
              aria-pressed={isListening}
              className="min-h-[44px] min-w-[44px] shrink-0"
            >
              {isListening ? (
                <MicOff className="h-4 w-4 text-red-400" aria-hidden="true" />
              ) : (
                <Mic
                  className={isTranscribing ? 'h-4 w-4 animate-pulse' : 'h-4 w-4'}
                  aria-hidden="true"
                />
              )}
            </Button>
          )}
        </div>
        <div className="flex items-center justify-between text-[11px] text-muted-foreground">
          <span>กด Ctrl+Enter เพื่อสร้างทันที</span>
          <span className="font-mono tabular-nums">
            {prompt.length.toLocaleString()} / {MAX_PROMPT_LENGTH.toLocaleString()}
          </span>
        </div>
      </div>

      {micError && (
        <p role="alert" className="text-xs text-red-400">
          {micError}
        </p>
      )}

      {/* Quick Starter Idea Chips */}
      <div className="flex flex-col gap-1.5">
        <span className="text-xs text-muted-foreground">ไอเดียเริ่มต้น (กดเพื่อเติมแล้วแก้ต่อได้)</span>
        <div className="flex flex-wrap gap-1.5">
          {STARTER_IDEA_CHIPS.map((chip) => (
            <button
              key={chip.label}
              type="button"
              disabled={isGenerating}
              onClick={() => {
                onUiClick?.('select');
                setPrompt(chip.prompt);
                setTheme(chip.theme);
                setError('');
              }}
              className="min-h-[44px] cursor-pointer rounded border border-border bg-card px-2.5 py-1 text-xs text-zinc-300 transition-colors duration-150 hover:border-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>

      {/* Theme Selector */}
      <div className="flex flex-col gap-1.5">
        <span className="text-xs text-muted-foreground">แนวเรื่อง</span>
        <div className="flex flex-wrap gap-1.5">
          {THEME_OPTIONS.map((opt) => {
            const active = theme === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={isGenerating}
                onClick={() => {
                  onUiClick?.('select');
                  setTheme(opt.id);
                }}
                aria-pressed={active}
                className={`min-h-[44px] cursor-pointer rounded border px-2.5 py-1 text-xs transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 ${
                  active
                    ? 'border-accent bg-accent/15 text-foreground'
                    : 'border-border bg-background text-muted-foreground hover:border-zinc-600 hover:text-zinc-200'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
        {theme === 'custom' && (
          <Input
            value={customTheme}
            onChange={(e) => setCustomTheme(e.target.value)}
            maxLength={80}
            disabled={isGenerating}
            aria-label="ระบุแนวเรื่องเอง"
            placeholder="ระบุแนวเรื่อง เช่น เกมโชว์เอาชีวิตรอด, ย้อนยุคอยุธยา, มวยปล้ำสัตว์ประหลาด..."
            className="mt-1 min-h-[44px] border-zinc-800 bg-transparent text-xs"
          />
        )}
      </div>

      {/* Duration Selector */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="shrink-0 text-xs text-muted-foreground">ความยาวตอน</span>
        <div className="flex flex-wrap items-center gap-1.5">
          {DURATION_OPTIONS.map((mins) => {
            const active = durationMinutes === mins;
            return (
              <button
                key={mins}
                type="button"
                disabled={isGenerating}
                onClick={() => {
                  onUiClick?.('select');
                  setDurationMinutes(mins);
                }}
                aria-pressed={active}
                className={`min-h-[44px] cursor-pointer whitespace-nowrap rounded border px-2.5 py-1 font-mono text-xs transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 ${
                  active
                    ? 'border-accent bg-accent/15 text-foreground'
                    : 'border-border bg-background text-muted-foreground hover:border-zinc-600 hover:text-zinc-200'
                }`}
              >
                {mins} นาที
              </button>
            );
          })}
        </div>
      </div>

      {/* Companion + Realtime Map Toggle */}
      <div className="flex flex-col gap-2 rounded border border-border bg-card p-2">
        <button
          type="button"
          role="switch"
          aria-checked={enableCompanion}
          disabled={isGenerating}
          onClick={() => {
            onUiClick?.('select');
            setEnableCompanion((prev) => !prev);
          }}
          className="flex min-h-[44px] w-full cursor-pointer items-center justify-between gap-2 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
        >
          <span className="flex flex-col gap-0.5">
            <span className="text-xs font-medium text-zinc-100">
              เปิดใช้ไพม่อน + แผนที่เรียลไทม์
            </span>
            <span className="text-xs text-muted-foreground">
              {enableCompanion
                ? 'คู่หูช่วยสอดแนมและอัปเดตแผนที่จุดเกิดเหตุแบบสด'
                : 'โหมดผู้บรรยายปกติ (ยังคงแผนที่จุดเกิดเหตุ)'}
            </span>
          </span>
          <span
            aria-hidden="true"
            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-150 ${
              enableCompanion
                ? 'border-accent bg-accent/25'
                : 'border-border bg-zinc-900'
            }`}
          >
            <span
              className={`h-3.5 w-3.5 rounded-full transition-transform duration-150 ${
                enableCompanion
                  ? 'translate-x-4 bg-accent'
                  : 'translate-x-0.5 bg-zinc-500'
              }`}
            />
          </span>
        </button>

        {enableCompanion && (
          <Input
            value={companionName}
            onChange={(e) => setCompanionName(e.target.value)}
            maxLength={40}
            disabled={isGenerating}
            placeholder="ชื่อคู่หูนำทาง (ไม่บังคับ · ค่าเริ่มต้น: ไพม่อน)"
            aria-label="ชื่อคู่หูนำทาง"
            className="min-h-[44px] border-zinc-800 bg-zinc-950 text-xs"
          />
        )}
      </div>

      {/* Collapsible Advanced Custom Builder */}
      <div className="border-t border-zinc-800/80 pt-2">
        <button
          type="button"
          aria-expanded={showAdvanced}
          onClick={() => setShowAdvanced((v) => !v)}
          className="flex min-h-[44px] w-full cursor-pointer items-center justify-between rounded text-xs text-muted-foreground transition-colors duration-150 hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span>ปรับแต่งตัวละคร / ของติดตัว / กฎพิเศษ (ไม่บังคับ)</span>
          {showAdvanced ? (
            <ChevronUp className="h-4 w-4" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          )}
        </button>

        {showAdvanced && (
          <div className="mt-2 flex flex-col gap-2">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Input
                value={mintName}
                onChange={(e) => setMintName(e.target.value)}
                maxLength={40}
                disabled={isGenerating}
                placeholder="ชื่อคู่หูในฉาก (เช่น แพรว)"
                aria-label="ชื่อคู่หูในฉาก"
                className="min-h-[44px] border-zinc-800 bg-transparent text-xs"
              />
              <Input
                value={knightName}
                onChange={(e) => setKnightName(e.target.value)}
                maxLength={40}
                disabled={isGenerating}
                placeholder="ชื่อบุคคลที่สาม (เช่น ยามเอก)"
                aria-label="ชื่อบุคคลที่สาม"
                className="min-h-[44px] border-zinc-800 bg-transparent text-xs"
              />
            </div>
            <Input
              value={inventoryText}
              onChange={(e) => setInventoryText(e.target.value)}
              maxLength={240}
              disabled={isGenerating}
              placeholder="ของติดตัวเริ่มต้น คั่นด้วย , (เช่น ไฟฉาย, มีดพับ, วิทยุ)"
              aria-label="ของติดตัวเริ่มต้น"
              className="min-h-[44px] border-zinc-800 bg-transparent text-xs"
            />
            <Input
              value={specialRule}
              onChange={(e) => setSpecialRule(e.target.value)}
              maxLength={240}
              disabled={isGenerating}
              placeholder="กฎพิเศษของตอน (เช่น ห้ามเอ่ยชื่อผี, ห้ามเปิดไฟเกิน 2 ครั้ง)"
              aria-label="กฎพิเศษของตอน"
              className="min-h-[44px] border-zinc-800 bg-transparent text-xs"
            />
          </div>
        )}
      </div>

      {error && <p role="alert" className="text-xs text-red-400">{error}</p>}

      <Button
        type="button"
        variant="default"
        size="sm"
        className="min-h-[44px]"
        disabled={isGenerating || prompt.trim().length < 2}
        onClick={() => void handleGenerate()}
      >
        {isGenerating ? 'กำลังให้ AI สร้างบทและพรีวิว...' : 'สร้างตอนด้วย AI'}
      </Button>
    </div>
  );
}
