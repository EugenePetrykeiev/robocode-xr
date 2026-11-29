import {test, expect} from '@playwright/test';

async function prepare(page, width, theme = 'light', language = 'uk') {
  await page.setViewportSize({width, height: 960});
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.clock.setFixedTime(new Date('2026-11-28T12:00:00Z'));
  await page.addInitScript(({theme, language}) => {
    localStorage.setItem('rx-storage-choice-v1', 'preferences');
    localStorage.setItem('rx-theme', theme);
    localStorage.setItem('rx-language', language);
    localStorage.setItem('rx-profile:layout', JSON.stringify({first:'Олена',last:'Лісова',role:'Викладач'}));
  }, {theme, language});
  await page.route('**/api/v1/teacher/auth/me', r => r.fulfill({json:{
    id:'layout', email:'layout@example.com', license:{id:1,seats:25,expires_on:'2026-12-08'},
  }}));
  await page.route('**/api/v1/teacher/classes?*', r => r.fulfill({json:{
    items:[{id:'c1',name:'7-А · Робототехніка',pin:'123456',seats:20}],total:1,allocated:20,available:5,
  }}));
  await page.route('**/api/v1/teacher/class-settings', r => r.fulfill({json:[]}));
  await page.route('**/api/v1/teacher/classes/c1/students?*', r => r.fulfill({json:{
    items:[{
      id:'s1',class_id:'c1',first_name:'Анна',last_name:'Лісова',public_id:'RX-100001',presence:null,
      levels:Array.from({length:16},(_,i)=>({level:i+1,is_open:i<6,completed:i<3})),
    }],total:1,
  }}));
}

async function checkViewport(page, width) {
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  const header = await page.locator('.topbar').boundingBox();
  const breadcrumbs = await page.locator('.breadcrumbs').boundingBox();
  expect(breadcrumbs.y).toBeGreaterThanOrEqual(header.y);
  expect(breadcrumbs.y + breadcrumbs.height).toBeLessThanOrEqual(header.y + header.height);
}

for (const width of [320, 514, 1440]) {
  for (const theme of ['light', 'dark']) {
    test(`class layout ${width} ${theme} @visual`, async ({page}) => {
      await prepare(page, width, theme);
      await page.goto('/teacher/#class/c1');
      await expect(page.locator('.level')).toHaveCount(16);
      const studentCard = await page.locator('.student').boundingBox();
      expect(studentCard.height).toBeLessThanOrEqual(width === 320 ? 190 : 150);
      await checkViewport(page, width);
      for (const level of await page.locator('.level').all()) {
        const box = await level.boundingBox();
        expect(Math.abs(box.width - box.height)).toBeLessThanOrEqual(1);
        expect(box.width).toBe(28);
      }
      await expect(page).toHaveScreenshot(`class-${width}-${theme}.png`, {fullPage:true});
    });
  }
}

for (const width of [320, 1440]) {
  for (const route of ['dashboard', 'classes', 'student/s1']) {
    test(`teacher ${route} ${width} @visual`, async ({page}) => {
      await prepare(page, width);
      await page.goto('/teacher/#' + route);
      await expect(page.locator('.topbar')).toBeVisible();
      await expect(page.locator('.content h1')).not.toHaveText('Вхід в кабінет викладача');
      await checkViewport(page, width);
      await expect(page).toHaveScreenshot(`teacher-${route.replace('/','-')}-${width}.png`, {fullPage:true});
    });
  }
}

test('German mobile import dialog @visual', async ({page}) => {
  await prepare(page, 320, 'light', 'de');
  await page.goto('/teacher/#class/c1');
  await page.getByRole('button', {name:'Schüler hinzufügen',exact:true}).click();
  await page.getByText('Liste importieren', {exact:true}).click();
  const dialog = page.getByRole('dialog');
  const box = await dialog.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(320);
  await expect(page).toHaveScreenshot('student-import-de-mobile.png');
});

test('student activity, timer and animated explanation fit on mobile', async ({page}) => {
  await prepare(page, 320);
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.route('**/api/v1/teacher/classes/c1/students?*', r => r.fulfill({json:{
    items:[{id:'s1',class_id:'c1',first_name:'Анна',last_name:'Лісова',public_id:'RX-100001',
      played_seconds:125,presence:{location:'level:2',activity:'code',idle:false,online:true},
      levels:Array.from({length:16},(_,i)=>({level:i+1,is_open:i<6,completed:i<3}))}],total:1,
  }}));
  await page.goto('/teacher/#student/s1');
  const status = page.locator('.student-state .activity-status');
  await expect(status).toHaveText('Пише код');
  await expect(page.locator('[data-play-seconds]')).toContainText('00:02:');
  await status.hover();
  await expect(status).toHaveAttribute('data-tooltip','Учень працює над програмою в редакторі коду.');
  await expect.poll(() => status.evaluate(element=>getComputedStyle(element,'::after').opacity)).toBe('1');
  await expect.poll(() => page.evaluate(()=>document.documentElement.scrollWidth)).toBe(320);
});

test('presence notification fits mobile and closes @visual', async ({page}) => {
  await prepare(page, 320);
  let requests = 0;
  await page.route('**/api/v1/teacher/notifications*', route => {
    requests++;
    return route.fulfill({json:{items:requests === 1 ? [] : [{
      id:1,kind:'student_joined',created_at:'2026-11-28T12:00:00Z',
      payload:{first_name:'Анна',last_name:'Лісова',class_name:'7-А · Робототехніка'},
    }],cursor:requests === 1 ? 0 : 1,has_more:false}});
  });
  await page.goto('/teacher/#dashboard');
  const notice = page.locator('.presence-notice');
  await expect(notice).toBeVisible({timeout:8000});
  await expect(notice).toContainText('Анна Лісова');
  const box = await notice.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(320);
  await expect(page.locator('#notification-stack')).toHaveScreenshot('presence-notice-mobile.png');
  await notice.getByRole('button',{name:'Закрити'}).click();
  await expect(notice).toHaveCount(0);
});
