import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, defineConfig, devices, webkit } from '@playwright/test';

function resolveBundledExecutable(defaultPath: string, dirPrefix: string, subPath: string): string | undefined {
  if (existsSync(defaultPath)) return defaultPath;
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH;
  if (!root || !existsSync(root)) return undefined;
  const candidates = readdirSync(root)
    .filter((name) => name.startsWith(dirPrefix))
    .sort()
    .reverse();
  for (const dir of candidates) {
    const candidate = join(root, dir, subPath);
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

const chromiumExe = resolveBundledExecutable(
  chromium.executablePath(),
  'chromium-',
  join('chrome-linux64', 'chrome'),
);
const webkitExe = resolveBundledExecutable(webkit.executablePath(), 'webkit-', 'pw_run.sh');

const chromiumLaunch = chromiumExe && chromiumExe !== chromium.executablePath()
  ? { launchOptions: { executablePath: chromiumExe } }
  : {};
const webkitLaunch = webkitExe && webkitExe !== webkit.executablePath()
  ? { launchOptions: { executablePath: webkitExe } }
  : {};

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30_000,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'off',
  },
  webServer: {
    command: 'npx vite preview --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
  projects: [
    { name: 'mobile-375x667', use: { ...devices['Desktop Chrome'], ...chromiumLaunch, viewport: { width: 375, height: 667 }, isMobile: false, hasTouch: true } },
    { name: 'mobile-390x844', use: { ...devices['Desktop Chrome'], ...chromiumLaunch, viewport: { width: 390, height: 844 }, isMobile: false, hasTouch: true } },
    { name: 'desktop-1280', use: { ...devices['Desktop Chrome'], ...chromiumLaunch, viewport: { width: 1280, height: 800 } } },
    ...(webkitExe
      ? [
          { name: 'webkit-mobile-390x844', use: { ...devices['Desktop Safari'], ...webkitLaunch, viewport: { width: 390, height: 844 }, isMobile: false, hasTouch: true } },
          { name: 'webkit-desktop-1280', use: { ...devices['Desktop Safari'], ...webkitLaunch, viewport: { width: 1280, height: 800 } } },
        ]
      : []),
  ],
});
