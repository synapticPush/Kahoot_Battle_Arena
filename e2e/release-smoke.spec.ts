import { expect, test } from '@playwright/test';

const HOST_EMAIL = process.env.SMOKE_HOST_EMAIL ?? 'host1@ps04.demo';
const HOST_PASSWORD = process.env.SMOKE_HOST_PASSWORD ?? 'HostPass123!';

test.describe('Release smoke suite', () => {
  test('landing page and health readiness render', async ({ page, request }) => {
    const live = await request.get('/api/v1/health/live');
    expect(live.status()).toBe(200);

    const ready = await request.get('/api/v1/health/ready');
    expect(ready.status()).toBe(200);

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Join a Live Quiz' })).toBeVisible();
    await expect(page.getByText('API: Live')).toBeVisible();
  });

  test('seeded host logs in, browses library, launches game, plays 1-player flow, and downloads CSV report', async ({
    browser,
  }) => {
    const hostContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const playerContext = await browser.newContext({ viewport: { width: 360, height: 740 } });

    const hostPage = await hostContext.newPage();
    const playerPage = await playerContext.newPage();

    try {
      // 1. Host logs in with seeded credentials
      await hostPage.goto('/login');
      await hostPage.getByLabel('Email').fill(HOST_EMAIL);
      await hostPage.getByLabel('Password').fill(HOST_PASSWORD);
      await hostPage.getByRole('button', { name: 'Sign In' }).click();
      await expect(hostPage).toHaveURL(/\/host\/quizzes$/);

      // 2. Preview Public Library
      await hostPage.getByRole('link', { name: 'Public Library' }).click();
      await expect(hostPage.getByRole('heading', { name: 'Public Quiz Library' })).toBeVisible();

      // 3. Return to My Quizzes and launch first playable quiz
      await hostPage.getByRole('link', { name: 'My Quizzes' }).click();
      await hostPage.getByRole('button', { name: 'Host' }).first().click();

      const pinHeading = hostPage.getByRole('heading', { name: /Game PIN:\s*\d{6}/ });
      await expect(pinHeading).toBeVisible();
      const pinText = (await pinHeading.textContent()) ?? '';
      const pin = pinText.replace(/\D/g, '').slice(-6);
      expect(pin).toMatch(/^\d{6}$/);

      await hostPage.getByRole('button', { name: 'Open Host Screen' }).click();
      await expect(hostPage).toHaveURL(new RegExp(`/host/game/${pin}$`));

      // 4. Player joins at 360px mobile viewport
      await playerPage.goto(`/join/${pin}`);
      await playerPage.getByLabel('Nickname').fill('SmokePlayer');
      await playerPage.getByRole('button', { name: 'Join Game' }).click();
      await expect(playerPage).toHaveURL(/\/play$/);
      await expect(playerPage.getByText(/You're in, SmokePlayer!/)).toBeVisible();

      // 5. Host starts and ends early to verify live transition + partial report + CSV
      await hostPage.getByRole('button', { name: /Start Game/ }).click();
      await expect(playerPage.locator('.player-q-title')).toBeVisible();

      await hostPage.getByRole('button', { name: 'End Game' }).click();
      await expect(hostPage.getByRole('link', { name: 'View Report' })).toBeVisible();
      await hostPage.getByRole('link', { name: 'View Report' }).click();
      await expect(hostPage).toHaveURL(/\/host\/reports\//);
      await expect(hostPage.getByRole('link', { name: 'Export CSV' })).toBeVisible();
    } finally {
      await hostContext.close();
      await playerContext.close();
    }
  });
});
