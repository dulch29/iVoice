const PASSCODE_STORAGE_KEY = 'ivoice:access-code';

export function getStoredPasscode(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.sessionStorage.getItem(PASSCODE_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function setStoredPasscode(code: string): void {
  if (typeof window === 'undefined') return;
  const trimmed = code.trim();
  try {
    if (!trimmed) {
      window.sessionStorage.removeItem(PASSCODE_STORAGE_KEY);
    } else {
      window.sessionStorage.setItem(PASSCODE_STORAGE_KEY, trimmed);
    }
  } catch {
    // ignore storage failures
  }
}

export function clearStoredPasscode(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(PASSCODE_STORAGE_KEY);
  } catch {
    // ignore storage failures
  }
}

export function getApiHeaders(): Record<string, string> {
  const code = getStoredPasscode();
  return code
    ? { 'Content-Type': 'application/json', 'x-ivoice-code': encodeURIComponent(code) }
    : { 'Content-Type': 'application/json' };
}
