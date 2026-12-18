'use client';

import { useEffect, useRef } from 'react';
import { EyeOff, ShieldAlert, Users } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  CornerBrackets,
  KeycapBar,
  KeycapHint,
} from '@/components/ui/game-frame';
import { trapTabKey } from '@/lib/a11y/focus-trap';
import type { PlayerSecretRole } from '@/lib/multiplayer/types';

export interface SecretRoleRevealProps {
  open: boolean;
  role: PlayerSecretRole;
  onDismiss: () => void;
}

export function SecretRoleReveal({
  open,
  role,
  onDismiss,
}: SecretRoleRevealProps) {
  const dismissButtonRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    dismissButtonRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onDismiss();
        return;
      }
      trapTabKey(e, panelRef.current);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (previousFocus && document.contains(previousFocus)) {
        previousFocus.focus();
      }
    };
  }, [open, onDismiss]);

  if (!open) return null;

  const isSaboteur = role.id === 'saboteur';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="secret-role-reveal-title"
      className="ivoice-backdrop-enter fixed inset-0 z-50 flex items-center justify-center bg-[#09090b]/92 p-4"
    >
      <div
        ref={panelRef}
        className={`ivoice-panel-enter relative flex w-full max-w-md flex-col gap-5 rounded-[2px] border bg-card p-6 ${
          isSaboteur ? 'border-red-700' : 'border-accent/60'
        }`}
      >
        <CornerBrackets variant={isSaboteur ? 'danger' : 'accent'} />
        <div
          aria-hidden="true"
          className={`h-px w-16 ${
            isSaboteur ? 'bg-red-500/80' : 'bg-accent/80'
          }`}
        />
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">
            บทบาทลับของคุณ (เห็นคนเดียว)
          </span>
          <Badge variant={isSaboteur ? 'crimson' : 'default'}>
            {isSaboteur ? 'ผู้บ่อนทำลาย' : 'ผู้รอดชีวิต'}
          </Badge>
        </div>

        <div className="flex items-start gap-3">
          <div
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-[2px] border ${
              isSaboteur
                ? 'border-red-900/70 bg-red-950/40 text-red-400'
                : 'border-border bg-[#060607] text-zinc-200'
            }`}
          >
            {isSaboteur ? (
              <ShieldAlert className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Users className="h-5 w-5" aria-hidden="true" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h2
              id="secret-role-reveal-title"
              className={`font-serif text-xl font-semibold tracking-wide ${
                isSaboteur ? 'text-red-400' : 'text-zinc-100'
              }`}
            >
              {role.title}
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-zinc-300">
              {role.objective}
            </p>
          </div>
        </div>

        {role.intel && (
          <div
            className={`rounded-[2px] border px-3.5 py-2.5 text-xs leading-relaxed ${
              isSaboteur
                ? 'border-red-900/60 bg-red-950/20 text-zinc-200'
                : 'border-border bg-[#060607] text-zinc-200'
            }`}
          >
            <span
              className={`block font-medium ${
                isSaboteur ? 'text-red-300' : 'text-zinc-100'
              }`}
            >
              ข้อมูลลับเฉพาะคุณ
            </span>
            <p className="mt-1 text-zinc-300">{role.intel}</p>
          </div>
        )}

        <Button
          ref={dismissButtonRef}
          type="button"
          variant={isSaboteur ? 'default' : 'secondary'}
          size="lg"
          onClick={onDismiss}
          className="min-h-[44px] w-full"
        >
          <EyeOff className="h-4 w-4" aria-hidden="true" />
          รับทราบและซ่อนบทบาท
        </Button>

        <KeycapBar className="hidden border-t border-border/50 pt-2.5 sm:flex">
          <KeycapHint keys="ESC" label="ปิด" />
        </KeycapBar>
      </div>
    </div>
  );
}
