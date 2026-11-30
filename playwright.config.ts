import { defineConfig, devices } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

// Load only this project's .env, using Node's built-in loader (no dotenv dependency).
// Variables already set in the shell take precedence over the file.
const envFile = path.join(__dirname, '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

// @captcha tests trigger an hCaptcha puzzle; they are left out unless the command line asks for
// them (e.g. --grep @captcha). A config grepInvert alone would also drop them from that run.
const captchaRequested = process.argv.some((arg) => arg.includes('@captcha'));

export default defineConfig({
  testDir: './tests',
  grepInvert: captchaRequested ? undefined : /@captcha/,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: 'html',
  use: {
    baseURL: process.env.BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'Google Chrome',
      use: { ...devices['Desktop Chrome'], channel: 'chrome' },
    },
  ],
});
