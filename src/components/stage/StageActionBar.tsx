'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronRight, Mic, MicOff, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { StoryChoice, VoiceProviderType } from '@/stories/types';

export interface StageActionBarProps {
  micSupported: boolean;
  isListening: boolean;
  isTranscribing?: boolean;
  interimTranscript: string;
  micError: string;
  onToggleMic: () => void;
  micIdleLabel: string;
  customInput: string;
  onCustomInputChange: (value: string) => void;
  maxInputLength: number;
  inputPlaceholder: string;
  inputAriaLabel: string;
  submitAriaLabel: string;
  isDisabled: boolean;
  onSubmitText: (text: string) => void;
  choices: StoryChoice[];
  onSelectChoice: (choice: StoryChoice, index: number) => void;
  inventory?: string[];
  onUseItem?: (item: string) => void;
  onOpenInventoryDrawer?: () => void;
  hideInventoryOnDesktop?: boolean;
  focusSignal?: number;
  voiceProvider?: VoiceProviderType | null;
  noThaiVoice?: boolean;
  showDevVoiceHint?: boolean;
  showFreeformTip?: boolean;
  voiceOnlyMode?: boolean;
  deadAirWarning?: boolean;
}

export function StageActionBar({
  micSupported,
  isListening,
  isTranscribing = false,
  interimTranscript,
  micError,
  onToggleMic,
  micIdleLabel,
  customInput,
  onCustomInputChange,
  maxInputLength,
  inputPlaceholder,
  inputAriaLabel,
  submitAriaLabel,
  isDisabled,
  onSubmitText,
  choices,
  onSelectChoice,
  inventory,
  onUseItem,
  onOpenInventoryDrawer,
  hideInventoryOnDesktop = false,
  focusSignal,
  voiceProvider,
  noThaiVoice = false,
  showDevVoiceHint = false,
  showFreeformTip = false,
  voiceOnlyMode = false,
  deadAirWarning = false,
}: StageActionBarProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const choicesKey = choices.map((c) => c.id).join('|');
  const [choicesPeekedForKey, setChoicesPeekedForKey] = useState<string | null>(
    null
  );
  const choicesRevealed =
    !voiceOnlyMode || choicesPeekedForKey === choicesKey;
  const visibleInventory = inventory ? inventory.slice(0, 6) : [];
  const hiddenInventoryCount =
    inventory && inventory.length > 6 ? inventory.length - 6 : 0;

  useEffect(() => {
    if (focusSignal && focusSignal > 0 && !isDisabled) {
      inputRef.current?.focus();
    }
  }, [focusSignal, isDisabled]);

  const handleInventoryClick = (item: string) => {
    if (isDisabled) return;
    if (onUseItem) {
      onUseItem(item);
    } else {
      onCustomInputChange(`ใช้${item} `);
    }
    inputRef.current?.focus();
  };

  return (
    <div className="flex flex-col gap-2.5 sm:gap-3">
      {/* Tactile Choice Cards (Clear actionable options above single-row Voice/Text dock) */}
      {choices.length > 0 &&
        (choicesRevealed ? (
          <div className="flex flex-col gap-2">
            {choices.map((choice, index) => (
              <Button
                key={choice.id}
                type="button"
                variant="choice"
                disabled={isDisabled}
                onClick={() => onSelectChoice(choice, index)}
                className="min-h-[48px] w-full justify-start gap-3 touch-manipulation rounded-[2px] border border-border/80 bg-[#111114]/90 px-3.5 py-2.5 text-left text-sm text-foreground transition-all duration-150 hover:border-accent/80 hover:bg-[#17171c] active:scale-[0.99]"
              >
                <kbd className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[2px] border border-border bg-[#060607] font-mono text-xs text-muted-foreground">
                  {index + 1}
                </kbd>
                <span className="min-w-0 flex-1 leading-snug">{choice.label}</span>
                <ChevronRight
                  className="h-4 w-4 shrink-0 text-muted-foreground/70"
                  aria-hidden="true"
                />
              </Button>
            ))}
          </div>
        ) : (
          <button
            type="button"
            data-testid="peek-choices-btn"
            disabled={isDisabled}
            onClick={() => setChoicesPeekedForKey(choicesKey)}
            className="min-h-[44px] w-full cursor-pointer rounded-[2px] border border-border/70 bg-[#111114]/80 px-3 py-2 text-xs text-muted-foreground transition-colors duration-150 hover:border-border hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
          >
            แอบดูตัวเลือก ({choices.length})
          </button>
        ))}

      {deadAirWarning && (
        <p
          role="status"
          aria-live="polite"
          data-testid="dead-air-warning"
          className="rounded-[2px] border border-red-700 bg-red-950/30 px-3 py-2 font-mono text-xs text-red-300"
        >
          DEAD AIR — เงียบเกินไปแล้ว พูดโต้ตอบหรือส่งคำสั่งทันที
        </p>
      )}

      {/* Quick Interactive Inventory Strip (when passed directly, e.g. Co-op Stage) */}
      {visibleInventory.length > 0 && (
        <div
          role="region"
          aria-label="ของติดตัว"
          className={`flex flex-col gap-2 rounded-[2px] border border-border bg-card/85 p-2.5 ${
            hideInventoryOnDesktop ? 'lg:hidden' : ''
          }`}
        >
          <div className="flex items-center justify-between px-1 text-xs text-muted-foreground">
            <span className="font-medium text-foreground/90">
              ของติดตัว ({inventory?.length ?? 0})
            </span>
            <span>แตะเพื่อใช้</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {visibleInventory.map((item, idx) => (
              <button
                key={`${item}-${idx}`}
                type="button"
                disabled={isDisabled}
                title={item}
                onClick={() => handleInventoryClick(item)}
                aria-label={`ใช้${item}`}
                className="min-h-[44px] max-w-[200px] cursor-pointer truncate rounded-[2px] border border-border bg-background/80 px-2.5 py-1 text-xs text-foreground/90 transition-all duration-150 ease-out hover:border-foreground/50 hover:bg-card hover:text-foreground active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
              >
                {item}
              </button>
            ))}
            {hiddenInventoryCount > 0 && onOpenInventoryDrawer && (
              <button
                type="button"
                disabled={isDisabled}
                onClick={onOpenInventoryDrawer}
                aria-label={`ดูของติดตัวอีก ${hiddenInventoryCount} ชิ้น`}
                className="min-h-[44px] cursor-pointer rounded-[2px] border border-border bg-card px-2.5 py-1 font-mono text-xs text-muted-foreground transition-colors duration-150 hover:border-foreground/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
              >
                +{hiddenInventoryCount}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Voice-First Dock: Dominant Crimson Mic CTA + Quiet Secondary Underline Input */}
      <div className="flex flex-col gap-2.5 border-t border-border/60 pt-3 pb-[max(0.25rem,env(safe-area-inset-bottom))]">
        {showFreeformTip && !isDisabled && (
          <p className="text-xs text-muted-foreground">
            พูดหรือพิมพ์แทรกนอกกรอบได้ทุกอย่าง — ขู่กลับ แกล้งหลอก หรือใช้ของในกระเป๋า
          </p>
        )}

        {micSupported ? (
          <Button
            type="button"
            variant={isListening ? 'default' : 'secondary'}
            size="lg"
            onClick={onToggleMic}
            disabled={isDisabled || isTranscribing}
            aria-pressed={isListening}
            aria-label={
              isTranscribing
                ? 'กำลังแปลงเสียงพูดเป็นข้อความ'
                : isListening
                  ? 'หยุดฟังเสียงไมโครโฟน'
                  : 'กดเพื่อพูดโต้ตอบด้วยไมโครโฟน'
            }
            className={
              isListening
                ? 'min-h-[48px] w-full touch-manipulation rounded-[2px] border border-red-600 bg-red-950/80 px-4 text-sm font-medium text-red-200 hover:bg-red-950'
                : 'min-h-[48px] w-full touch-manipulation rounded-[2px] border border-orange-400/30 bg-accent px-4 text-sm font-semibold text-accent-foreground hover:bg-[#FB923C]'
            }
          >
            {isTranscribing ? (
              <>
                <Mic className="h-4 w-4 animate-pulse" aria-hidden="true" />
                <span>กำลังแปลงเสียงเป็นข้อความ...</span>
              </>
            ) : isListening ? (
              <>
                <MicOff className="h-4 w-4 text-red-300" aria-hidden="true" />
                <span>กำลังฟังเสียงของคุณ... (กดเพื่อหยุด)</span>
              </>
            ) : (
              <>
                <Mic className="h-4 w-4" aria-hidden="true" />
                <span>{micIdleLabel}</span>
                <kbd className="hidden h-5 items-center justify-center rounded-[2px] border border-black/25 bg-black/15 px-1.5 font-mono text-[11px] font-normal text-accent-foreground sm:inline-flex">
                  Space
                </kbd>
              </>
            )}
          </Button>
        ) : (
          <p className="text-center text-xs text-muted-foreground">
            เบราว์เซอร์นี้ไม่รองรับไมค์ — แนะนำเปิดใน Chrome / Safari
            หรือพิมพ์โต้ตอบด้านล่าง
          </p>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSubmitText(customInput);
          }}
          className="flex items-center gap-2"
        >
          <Input
            ref={inputRef}
            value={customInput}
            onChange={(e) => onCustomInputChange(e.target.value)}
            maxLength={maxInputLength}
            placeholder={inputPlaceholder}
            disabled={isDisabled}
            aria-label={inputAriaLabel}
            className="min-h-[44px] min-w-0 flex-1 rounded-none border-0 border-b border-border/60 bg-transparent px-1 text-base text-foreground placeholder:text-muted-foreground/65 shadow-none focus-visible:border-foreground/60 focus-visible:ring-0 sm:text-sm"
          />
          <Button
            type="submit"
            variant="ghost"
            size="icon"
            disabled={isDisabled || !customInput.trim()}
            aria-label={submitAriaLabel}
            className="min-h-[44px] min-w-[44px] shrink-0 rounded-[2px] text-muted-foreground hover:text-foreground"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
          </Button>
        </form>

        {isListening && interimTranscript && (
          <p
            role="status"
            aria-live="polite"
            className="rounded-[2px] border border-red-900/40 bg-red-950/20 px-3 py-2 text-center text-sm text-zinc-200"
          >
            “{interimTranscript}”
          </p>
        )}

        {micError && (
          <p role="alert" className="text-center text-xs text-red-400">
            {micError}
          </p>
        )}

        {customInput.length >= maxInputLength - 100 && (
          <p className="text-right font-mono text-xs text-muted-foreground">
            {customInput.length}/{maxInputLength}
          </p>
        )}
      </div>

      {voiceProvider === 'browser' && noThaiVoice && (
        <p className="text-center text-xs text-muted-foreground">
          เครื่องนี้ไม่มีเสียงภาษาไทย จึงแสดงเป็นข้อความอย่างเดียว ·
          ลองเปิดด้วย Microsoft Edge หรือเพิ่มเสียงไทยใน Windows
        </p>
      )}

      {showDevVoiceHint &&
        process.env.NODE_ENV !== 'production' &&
        (voiceProvider === 'browser' ||
          voiceProvider === 'edge' ||
          voiceProvider === 'gtts') && (
          <p className="text-center text-xs text-muted-foreground">
            [dev] โหมดเสียงสำรอง ({voiceProvider})
          </p>
        )}
    </div>
  );
}
