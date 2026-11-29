import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\//, route => route.abort());
  await page.emulateMedia({reducedMotion: 'reduce'});
});

test('admin sign-in on desktop @visual', async ({ page }) => {
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/');
  await expect(page.getByRole('heading', {name: 'Вхід до панелі'})).toBeVisible();
  await expect(page).toHaveScreenshot('admin-login-desktop.png');
});

test('teacher dashboard on mobile @visual', async ({ page }) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.clock.setFixedTime(new Date('2026-11-26T12:00:00Z'));
  await page.addInitScript(() => {
    localStorage.setItem('rx-profile:visual-teacher', JSON.stringify({first:'Олена', last:'Лісова', role:'Викладач'}));
  });
  await page.route('**/api/v1/teacher/auth/me', route => route.fulfill({
    json: {id: 'visual-teacher', email: 'visual@example.com',
      license: {id: 1, company: 'XR Academy', seats: 63, expires_on: null}},
  }));
  await page.route('**/api/v1/teacher/classes?*', route => route.fulfill({json: {items: [], total: 0, allocated: 0, available: 63}}));
  await page.route('**/api/v1/teacher/class-settings', route => route.fulfill({json: []}));
  await page.goto('/teacher/#dashboard');
  await expect(page.locator('.stat .ring strong')).toHaveText(['63', '—', '—']);
  await page.getByRole('button', {name: 'Відхилити', exact: true}).click();
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page).toHaveScreenshot('teacher-dashboard-mobile.png');
});

test('license creation form on desktop @visual', async ({ page }) => {
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/');
  await page.locator('#login-user').fill(process.env.RX_TEST_ADMIN);
  await page.locator('#login-pass').fill(process.env.RX_TEST_PASSWORD);
  await page.getByRole('button', {name: 'Увійти'}).click();
  await page.getByRole('button', {name: 'Створити нову ліцензію'}).click();
  await expect(page.getByRole('heading', {name: 'Нова ліцензія'})).toBeVisible();
  await expect(page).toHaveScreenshot('license-create-desktop.png', {fullPage: true});
});

test('license creation form on mobile @visual', async ({ page }) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/');
  await page.locator('#login-user').fill(process.env.RX_TEST_ADMIN);
  await page.locator('#login-pass').fill(process.env.RX_TEST_PASSWORD);
  await page.getByRole('button', {name: 'Увійти'}).click();
  await page.getByRole('button', {name: 'Створити нову ліцензію'}).click();
  await page.getByRole('button', {name: 'Додати отримувача ліцензії'}).click();
  await expect(page.getByRole('heading', {name: 'Контакти отримувача ліцензії'})).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await expect(page).toHaveScreenshot('license-create-mobile.png', {fullPage: true});
});

test('teacher mobile student workflow fits and is translated in four languages', async ({page}) => {
  await page.setViewportSize({width: 320, height: 800});
  await page.addInitScript(() => {
    localStorage.setItem('rx-storage-choice-v1', 'preferences');
    localStorage.setItem('rx-profile:visual-teacher', JSON.stringify({first:'Олена', last:'Лісова', role:'Викладач'}));
  });
  await page.route('**/api/v1/teacher/auth/me', route => route.fulfill({
    json: {id:'visual-teacher', email:'visual@example.com',
      license: {id:1, company:'XR', seats:10, expires_on:null}},
  }));
  await page.route('**/api/v1/teacher/classes?*', route => route.fulfill({json:{
    items:[{id:'c1', name:'7-А', seats:10, pin:'123456'}], total:1, allocated:10, available:0,
  }}));
  await page.route('**/api/v1/teacher/classes/c1/students?*', route => route.fulfill({json:{
    items:[{id:'s1', class_id:'c1', first_name:'Анна', last_name:'Лісова', public_id:'RX-100001',
      presence:null, levels:Array.from({length:16}, (_,i) => ({level:i+1,is_open:false,completed:false}))}], total:1,
  }}));
  await page.route('**/api/v1/teacher/class-settings', route => route.fulfill({json:[]}));
  await page.goto('/teacher/#class/c1');
  for (const [language, label] of [['uk','Додати учня'], ['en','Add student'], ['de','Schüler hinzufügen'], ['es','Añadir estudiante']]) {
    await page.locator('.language-trigger').click();
    await page.locator('[data-language="' + language + '"]').click();
    await expect(page.getByRole('button', {name:label, exact:true})).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await page.getByRole('button', {name:label, exact:true}).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await page.getByRole('dialog').locator('.modal-top button').click();
  }
  await page.locator('.language-trigger').click();
  await page.locator('[data-language="uk"]').click();
  await page.goto('/teacher/#classes');
  await page.getByRole('button', {name:'Створити клас',exact:true}).click();
  await expect(page.getByRole('status')).toHaveText('Усі місця ліцензії вже розподілені між класами.');
  await expect(page.getByRole('dialog')).toBeHidden();
});
