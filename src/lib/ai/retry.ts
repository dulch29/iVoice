const RETRY_DELAYS_MS = [900, 2000];

export function isNonRetryableGeminiError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  if (error instanceof SyntaxError) return true;
  const name = (error as { name?: unknown }).name;
  if (name === 'ZodError' || name === 'SyntaxError' || name === 'AbortError') {
    return true;
  }
  const status = (error as { status?: unknown }).status;
  if (status === 400 || status === 401 || status === 403 || status === 404) {
    return true;
  }
  const message =
    error instanceof Error
      ? error.message
      : String((error as { message?: unknown }).message ?? '');
  return /timed?\s*out|ETIMEDOUT|AbortError/i.test(message);
}

export async function runWithGeminiRetry<T>(
  fn: () => Promise<T>
): Promise<T> {
  let lastError: unknown;

  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (
        isNonRetryableGeminiError(error) ||
        attempt >= RETRY_DELAYS_MS.length
      ) {
        break;
      }
      const jitter = Math.floor(Math.random() * 250);
      await new Promise((resolve) =>
        setTimeout(resolve, RETRY_DELAYS_MS[attempt] + jitter)
      );
    }
  }

  throw lastError ?? new Error('Gemini request failed');
}
