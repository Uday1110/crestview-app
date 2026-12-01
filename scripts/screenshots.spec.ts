/**
 * Captures docs/screenshots for every screen in light and dark theme at 1440px,
 * and asserts the layout constraints: no horizontal scroll at 1440 / 1100, and
 * still usable at 375.
 *
 * Run with: npx playwright test -c playwright.screenshots.config.ts
 */
import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const DEMO_PASSWORD = process.env.SEED_PASSWORD ?? 'CrestviewDemo!2026';
const OUT_DIR = path.resolve('docs/screenshots');

const SCREENS = [
  { slug: 'triage-board', route: '/triage-board', settle: 'Triage Board' },
  { slug: 'action-queue', route: '/action-queue', settle: 'Action Queue' },
  { slug: 'audit-ledger', route: '/audit-ledger', settle: 'Audit Ledger (Read-only)' },
  { slug: 'cost-lens', route: '/cost-lens', settle: 'Recorded & projected spend' },
  { slug: 'rule-lab', route: '/rule-lab', settle: 'Rule Lab' },
  { slug: 'health-desk', route: '/health-desk', settle: 'Health Desk' },
] as const;

async function signInAsAdmin(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Work Email').fill('admin@crestviewlife.in');
  await page.getByLabel('Password').fill(DEMO_PASSWORD);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(/\/triage-board/);
}

async function assertNoHorizontalScroll(page: Page, label: string) {
  const overflow = await page.evaluate(() => {
    const docEl = document.documentElement;
    const leaks: string[] = [];
    if (docEl.scrollWidth > docEl.clientWidth + 1) {
      document.querySelectorAll('*').forEach((el) => {
        const rect = el.getBoundingClientRect();
        if (rect.right <= docEl.clientWidth + 1) return;
        let parent: Element | null = el.parentElement;
        while (parent) {
          if (getComputedStyle(parent).overflowX !== 'visible') return;
          parent = parent.parentElement;
        }
        leaks.push(`${el.tagName}.${(el as HTMLElement).className || '-'}@${Math.round(rect.right)}`);
      });
    }
    return { scrollWidth: docEl.scrollWidth, clientWidth: docEl.clientWidth, leaks: leaks.slice(0, 8) };
  });
  expect(
    overflow.scrollWidth,
    `${label}: document scrolls horizontally (${overflow.scrollWidth} > ${overflow.clientWidth}); leaks: ${overflow.leaks.join(', ') || 'none found'}`,
  ).toBeLessThanOrEqual(overflow.clientWidth + 1);
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`${scheme} theme`, () => {
    test.use({ colorScheme: scheme, viewport: { width: 1440, height: 1000 } });

    test(`captures all seven screens (${scheme})`, async ({ page }) => {
      fs.mkdirSync(OUT_DIR, { recursive: true });

      // 01 — Sign in (unauthenticated)
      await page.goto('/login');
      await expect(page.getByText('Sign in')).toBeVisible();
      await page.waitForTimeout(350);
      await page.screenshot({
        path: path.join(OUT_DIR, `01-sign-in-${scheme}-1440.png`),
        fullPage: true,
      });
      await assertNoHorizontalScroll(page, `sign-in ${scheme} 1440`);

      await signInAsAdmin(page);

      let index = 2;
      for (const screen of SCREENS) {
        await page.goto(screen.route);
        await expect(page.getByText(screen.settle).first()).toBeVisible();
        await page.waitForTimeout(350);
        await page.screenshot({
          path: path.join(
            OUT_DIR,
            `${String(index).padStart(2, '0')}-${screen.slug}-${scheme}-1440.png`,
          ),
          fullPage: true,
        });
        await assertNoHorizontalScroll(page, `${screen.slug} ${scheme} 1440`);
        index += 1;
      }
    });

    test(`captures Case Drawer and Verification Gate (${scheme})`, async ({ page }) => {
      fs.mkdirSync(OUT_DIR, { recursive: true });

      // The gate is underwriter/ops only, so this pass signs in as the underwriter.
      await page.goto('/login');
      await page.getByLabel('Work Email').fill('underwriter@crestviewlife.in');
      await page.getByLabel('Password').fill(DEMO_PASSWORD);
      await page.getByRole('button', { name: 'Continue' }).click();
      await expect(page).toHaveURL(/\/triage-board/);

      await page.getByRole('button', { name: /CV-2026-4104/ }).click();
      const drawer = page.getByRole('dialog', { name: /Case Drawer CV-2026-4104/i });
      await expect(drawer).toBeVisible();
      await page.waitForTimeout(500); // let the 200ms fade-and-rise settle
      await page.screenshot({
        path: path.join(OUT_DIR, `08-case-drawer-${scheme}-1440.png`),
        fullPage: false,
      });
      await assertNoHorizontalScroll(page, `case drawer ${scheme} 1440`);

      await drawer.getByRole('button', { name: 'Open Verification Gate' }).click();
      const gate = page.getByRole('dialog', { name: 'Verification & Action Gate' });
      await expect(gate).toBeVisible();
      await page.waitForTimeout(500);
      await page.screenshot({
        path: path.join(OUT_DIR, `09-verification-gate-${scheme}-1440.png`),
        fullPage: false,
      });
      await assertNoHorizontalScroll(page, `verification gate ${scheme} 1440`);
    });
  });
}

test.describe('responsive constraints', () => {
  test.use({ colorScheme: 'light' });

  test('no horizontal scroll at 1100px and usable at 375px', async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 900 });
    await signInAsAdmin(page);

    for (const screen of SCREENS) {
      await page.goto(screen.route);
      await expect(page.getByText(screen.settle).first()).toBeVisible();
      await assertNoHorizontalScroll(page, `${screen.slug} 1100`);
    }

    // Case Drawer over the dimmed board, still at 1100px.
    await page.goto('/triage-board');
    await page.getByRole('button', { name: /CV-2026-4104/ }).click();
    await expect(page.getByRole('dialog', { name: /Case Drawer CV-2026-4104/i })).toBeVisible();
    await assertNoHorizontalScroll(page, 'case drawer 1100');
    await page.waitForTimeout(500);
    await page.screenshot({
      path: path.join(OUT_DIR, '10-case-drawer-light-1100.png'),
      fullPage: false,
    });

    // 375px: every screen still reachable, nav still operable.
    await page.setViewportSize({ width: 375, height: 800 });
    for (const screen of SCREENS) {
      await page.goto(screen.route);
      await expect(page.getByText(screen.settle).first()).toBeVisible();
      await assertNoHorizontalScroll(page, `${screen.slug} 375`);
    }
  });
});
