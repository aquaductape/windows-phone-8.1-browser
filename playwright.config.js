import {defineConfig, devices} from '@playwright/test';

const port=Number(process.env.WINDOWS_PHONE_TEST_PORT||5187);
if(!Number.isInteger(port)||port<1||port>65535)throw new Error('WINDOWS_PHONE_TEST_PORT must be a valid TCP port');
const baseURL=`http://127.0.0.1:${port}`;
const snapshot=process.env.WINDOWS_PHONE_TEST_SNAPSHOT==='1';

export default defineConfig({
  testDir: './tests/browser',
  outputDir: process.env.WINDOWS_PHONE_TEST_PORT?`test-results-${port}`:'test-results',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: process.env.CI ? 1 : 2,
  timeout: 30000,
  expect: {timeout: 5000},
  reporter: [['list'], ['html', {open: 'never',outputFolder:process.env.WINDOWS_PHONE_TEST_PORT?`playwright-report-${port}`:'playwright-report'}],['./tools/dev-snapshot-cleanup.mjs']],
  use: {
    ...devices['Desktop Chrome'],
    baseURL,
    // The emulator's 480x800 display above the 53 px navigation bar.
    viewport: {width: 480, height: 853},
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure'
  },
  webServer: {
    command: snapshot?`node tools/dev-snapshot-server.mjs --port ${port}`:`npm run dev -- --host 127.0.0.1 --port ${port} --strictPort --bypass-lock`,
    url: baseURL,
    // Each run owns its server. Borrowing another run's server lets that run's
    // cleanup kill this one; parallel invocations must select distinct ports.
    reuseExistingServer: false,
    stdout: snapshot?'pipe':'ignore',
    timeout: 30000
  }
});
