'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  CornerBrackets,
  KeycapBar,
  KeycapHint,
} from '@/components/ui/game-frame';
import { Input } from '@/components/ui/input';
import { trapTabKey } from '@/lib/a11y/focus-trap';
import { setStoredPasscode } from '@/lib/security/client-auth';

export function PasscodePrompt({
  onSubmit,
  onCancel,
}: {
  onSubmit: () => void;
  onCancel?: () => void;
}) {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    inputRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && onCancel) {
        e.preventDefault();
        onCancel();
        return;
      }
      trapTabKey(e, formRef.current);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (previousFocus && document.contains(previousFocus)) {
        previousFocus.focus();
      }
    };
  }, [onCancel]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = code.trim();
    if (!trimmed) {
      setError('กรุณาใส่รหัสผ่าน');
      return;
    }
    setStoredPasscode(trimmed);
    setError('');
    onSubmit();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="passcode-prompt-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onCancel?.();
        }
      }}
      className="ivoice-backdrop-enter fixed inset-0 z-50 flex items-center justify-center bg-[#09090b]/90 px-6"
    >
      <form
        ref={formRef}
        onSubmit={handleSubmit}
        className="ivoice-popover-enter relative w-full max-w-sm rounded-[2px] border border-border bg-card p-6 shadow-md"
      >
        <CornerBrackets />
        <h2
          id="passcode-prompt-title"
          className="font-serif text-xl font-semibold tracking-wide text-foreground"
        >
          ใส่รหัสผ่านเพื่อเข้าเล่น
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          เซิร์ฟเวอร์เปิดการจำกัดสิทธิ์ไว้ กรุณากรอกรหัสผ่านที่ได้รับ
        </p>

        <div className="mt-4 flex flex-col gap-3">
          <Input
            ref={inputRef}
            type="password"
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
              if (error) setError('');
            }}
            placeholder="กรอกรหัสผ่านเข้าเล่น"
            aria-label="รหัสผ่านเข้าเล่น"
            className="min-h-[44px]"
            autoFocus
          />
          {error && <p role="alert" className="text-xs text-red-400">{error}</p>}

          <div className="flex items-center justify-end gap-2 pt-1">
            {onCancel && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="min-h-[44px]"
                onClick={onCancel}
              >
                ยกเลิก
              </Button>
            )}
            <Button
              type="submit"
              variant="default"
              size="sm"
              className="min-h-[44px]"
            >
              ยืนยัน
            </Button>
          </div>

          <KeycapBar className="hidden border-t border-border/50 pt-2.5 sm:flex">
            <KeycapHint keys="ESC" label="ยกเลิก" />
            <KeycapHint keys="Enter" label="ยืนยัน" />
          </KeycapBar>
        </div>
      </form>
    </div>
  );
}
