import { defineConfig, devices } from '@playwright/test';

const PORT = 3105;
const BASE_URL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 60_000,
  expect: {
    timeout: 10_000,
  },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: BASE_URL,
    trace: 'off',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
      },
    },
  ],
  webServer: {
    command: `npx next start -H 127.0.0.1 -p ${PORT}`,
    url: `${BASE_URL}/api/health`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      ...process.env,
      // Enforce zero paid API spend during E2E verification
      GEMINI_API_KEY: '',
      GEMINI_API_KEYS: '',
      ELEVENLABS_API_KEY: '',
      ELEVENLABS_API_KEYS: '',
      OPENAI_API_KEY: '',
      AZURE_SPEECH_KEY: '',
      IVOICE_ACCESS_CODE: '',
    },
  },
});
