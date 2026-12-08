import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.APP_PORT ?? 8010);
const BASE_URL = process.env.BASE_URL ?? `http://127.0.0.1:${PORT}`;
const isWindows = process.platform === 'win32';
const defaultPython = isWindows
  ? path.resolve('backend/.venv/Scripts/python.exe')
  : path.resolve('backend/.venv/bin/python');
const PYTHON_BIN = process.env.PYTHON_BIN ?? defaultPython;
const DATABASE_URL = process.env.DATABASE_URL;

export default defineConfig({
  testDir: './e2e/tests',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 2 : 1,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: [
    ['list'],
    ['html', { outputFolder: 'e2e/report', open: 'never' }],
    ['json', { outputFile: 'e2e/report/results.json' }],
  ],
  use: {
    baseURL: BASE_URL,
    viewport: { width: 1440, height: 900 },
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    trace: 'on',
    video: 'on',
    screenshot: 'on',
  },
  webServer: {
    command: `"${PYTHON_BIN}" -m uvicorn app.main:app --host 127.0.0.1 --port ${PORT}`,
    cwd: 'backend',
    url: `${BASE_URL}/api/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      ENABLE_TEST_API: '1',
      RESET_DB_ON_START: '1',
      PYTHONUTF8: '1',
      PYTHONIOENCODING: 'utf-8',
      ...(DATABASE_URL ? { DATABASE_URL } : {}),
    },
  },
  outputDir: 'e2e/test-results',
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
  ],
});
