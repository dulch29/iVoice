'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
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

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!onCancel) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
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
      className="ivoice-backdrop-enter fixed inset-0 z-50 flex items-center justify-center bg-black/80 px-6"
    >
      <form
        onSubmit={handleSubmit}
        className="ivoice-popover-enter w-full max-w-sm rounded-md border border-border bg-card p-6 shadow-md"
      >
        <h2
          id="passcode-prompt-title"
          className="text-base font-semibold tracking-tight text-foreground"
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
          {error && <p className="text-xs text-red-400">{error}</p>}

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
        </div>
      </form>
    </div>
  );
}
