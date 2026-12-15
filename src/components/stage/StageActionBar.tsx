'use client';

import { useEffect, useRef } from 'react';
import { Mic, MicOff, Send } from 'lucide-react';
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
}: StageActionBarProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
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
      {/* Suggested Choices (Above Mic/Input so Primary Voice CTA sits in mobile thumb zone) */}
      {choices.length > 0 && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>ตัวเลือกเฉพาะหน้า หรือพูด/พิมพ์สั่งทำอะไรก็ได้</span>
            <span className="hidden font-mono sm:inline">กด 1–3</span>
          </div>
          <div className="flex flex-col gap-1.5">
            {choices.map((choice, index) => (
              <Button
                key={choice.id}
                type="button"
                variant="choice"
                disabled={isDisabled}
                onClick={() => onSelectChoice(choice, index)}
                className="min-h-[44px] py-2 text-sm"
              >
                <kbd className="hidden h-5 w-5 shrink-0 items-center justify-center rounded border border-zinc-700 bg-zinc-950 font-mono text-xs text-muted-foreground sm:inline-flex">
                  {index + 1}
                </kbd>
                <span className="min-w-0 flex-1">{choice.label}</span>
              </Button>
            ))}
          </div>
        </div>
      )}

      {/* Quick Interactive Inventory Strip */}
      {visibleInventory.length > 0 && (
        <div
          role="region"
          aria-label="ของติดตัว"
          className={`flex flex-col gap-2 rounded-md border border-border bg-card/80 p-2 ${
            hideInventoryOnDesktop ? 'lg:hidden' : ''
          }`}
        >
          <div className="flex items-center justify-between px-1 text-xs text-muted-foreground">
            <span className="font-medium text-zinc-300">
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
                className="min-h-[44px] max-w-[200px] cursor-pointer truncate rounded border border-border bg-zinc-950 px-2.5 py-1 text-xs text-zinc-200 transition-all duration-150 ease-out hover:border-zinc-500 hover:bg-zinc-900 hover:text-white active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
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
                className="min-h-[44px] cursor-pointer rounded border border-border bg-zinc-900/60 px-2.5 py-1 font-mono text-xs text-muted-foreground transition-colors duration-150 hover:border-zinc-600 hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
              >
                +{hiddenInventoryCount}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Primary Voice + Freeform Text Input (Bottom Thumb Zone) */}
      <div className="sticky bottom-0 z-20 -mx-1 flex flex-col gap-2 bg-background/95 px-1 pt-2 pb-[max(0.25rem,env(safe-area-inset-bottom))]">
        {showFreeformTip && !isDisabled && (
          <p className="hidden text-center text-xs text-muted-foreground sm:block">
            เคล็ดลับ: กดตัวเลือกด้านบน หรือพูด/พิมพ์สั่งทำอะไรนอกกรอบก็ได้ — ระบบจะเล่นตามผลลัพธ์จริง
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
                ? 'min-h-[44px] w-full border-red-700 bg-red-950/60 text-red-200 hover:bg-red-950/80'
                : 'min-h-[44px] w-full border-red-900/50 bg-accent text-accent-foreground hover:bg-red-800'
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
                <span>
                  {micIdleLabel}
                  <span className="hidden sm:inline"> (หรือกด Space ค้าง)</span>
                </span>
              </>
            )}
          </Button>
        ) : (
          <p className="text-center text-xs text-muted-foreground">
            เบราว์เซอร์นี้ไม่รองรับไมค์ — แนะนำเปิดใน Chrome / Safari
            หรือพิมพ์โต้ตอบด้านล่าง
          </p>
        )}

        {isListening && interimTranscript && (
          <p
            role="status"
            aria-live="polite"
            className="rounded border border-red-900/40 bg-red-950/20 px-3 py-2 text-center text-sm text-zinc-200"
          >
            “{interimTranscript}”
          </p>
        )}

        {micError && (
          <p role="alert" className="text-center text-xs text-red-400">
            {micError}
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
            className="min-h-[44px] border-border bg-card/80 text-sm"
          />
          <Button
            type="submit"
            variant="secondary"
            size="icon"
            disabled={isDisabled || !customInput.trim()}
            aria-label={submitAriaLabel}
            className="min-h-[44px] min-w-[44px] shrink-0"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
          </Button>
        </form>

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
