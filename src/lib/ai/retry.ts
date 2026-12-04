const RETRY_DELAYS_MS = [900, 2000];

function isNonRetryableGeminiError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const status = (error as { status?: unknown }).status;
  return status === 400 || status === 401 || status === 403;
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
