'use client';

import { Mic, MicOff, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { StoryChoice, VoiceProviderType } from '@/stories/types';

export interface StageActionBarProps {
  micSupported: boolean;
  isListening: boolean;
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
  voiceProvider?: VoiceProviderType | null;
  noThaiVoice?: boolean;
  showDevVoiceHint?: boolean;
  showFreeformTip?: boolean;
}

export function StageActionBar({
  micSupported,
  isListening,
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
  voiceProvider,
  noThaiVoice = false,
  showDevVoiceHint = false,
  showFreeformTip = false,
}: StageActionBarProps) {
  return (
    <div className="flex flex-col gap-4">
      {/* Suggested Choices (Above Mic/Input so Primary Voice CTA sits in mobile thumb zone) */}
      {choices.length > 0 && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>เลือกแนวทาง หรือพูด/พิมพ์ทำอะไรก็ได้</span>
            <span className="hidden font-mono sm:inline">กด 1–3</span>
          </div>
          <div className="flex flex-col gap-2">
            {choices.map((choice, index) => (
              <Button
                key={choice.id}
                type="button"
                variant="choice"
                disabled={isDisabled}
                onClick={() => onSelectChoice(choice, index)}
                className="min-h-[44px] text-sm"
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

      {/* Primary Voice + Freeform Text Input (Bottom Thumb Zone) */}
      <div className="flex flex-col gap-2.5">
        {showFreeformTip && !isDisabled && (
          <p className="text-center text-xs text-muted-foreground">
            เคล็ดลับ: กดตัวเลือกด้านบน หรือพูด/พิมพ์สั่งทำอะไรนอกกรอบก็ได้ — ระบบจะเล่นตามผลลัพธ์จริง
          </p>
        )}
        {micSupported ? (
          <Button
            type="button"
            variant={isListening ? 'default' : 'secondary'}
            size="lg"
            onClick={onToggleMic}
            disabled={isDisabled}
            aria-pressed={isListening}
            aria-label={
              isListening ? 'หยุดฟังเสียงไมโครโฟน' : 'กดเพื่อพูดโต้ตอบด้วยไมโครโฟน'
            }
            className={
              isListening
                ? 'min-h-[44px] w-full border-red-700 bg-red-950/60 text-red-200 hover:bg-red-950/80'
                : 'min-h-[44px] w-full border-red-900/50 bg-accent text-accent-foreground hover:bg-red-800'
            }
          >
            {isListening ? (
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
