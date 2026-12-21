import { ElevenLabsClient } from '@elevenlabs/elevenlabs-js';

let cachedClient: ElevenLabsClient | null = null;

/**
 * Shared server-side ElevenLabs SDK client.
 * Reads `ELEVENLABS_API_KEY` from `process.env` (loaded from `.env.local` by Next.js).
 */
export function getElevenLabsClient(apiKey?: string): ElevenLabsClient {
  if (apiKey) {
    return new ElevenLabsClient({ apiKey });
  }
  if (!cachedClient) {
    cachedClient = new ElevenLabsClient();
  }
  return cachedClient;
}
