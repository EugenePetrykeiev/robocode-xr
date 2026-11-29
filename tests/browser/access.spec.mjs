import { test, expect } from '@playwright/test';

test('incorrect administrator credentials show an error and allow retry', async ({page}) => {
  await page.setViewportSize({width:390, height:844});
  await page.goto('/');
  await page.locator('#login-user').fill(process.env.RX_TEST_ADMIN);
  await page.locator('#login-pass').fill('incorrect-password');
  await page.getByRole('button', {name:'Увійти'}).click();
  const toast = page.locator('.toast-error');
  await expect(toast).toHaveAttribute('role', 'alert');
  await expect(toast).toContainText('Неправильний логін або пароль');
  const bounds = await toast.boundingBox();
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(844);
  expect(bounds.x + bounds.width).toBeGreaterThan(350);
  await page.locator('#login-pass').fill(process.env.RX_TEST_PASSWORD);
  await page.getByRole('button', {name:'Увійти'}).click();
  await expect(page.getByRole('heading', {name:'Список ліцензій', exact:true})).toBeVisible();
  await expect(toast).toHaveCount(0);
});

test('administrator issues and archives a licence, teacher gets the current quota', async ({ page, browser, baseURL }) => {
  test.setTimeout(45000);
  const company = 'E2E XR Academy';
  const email = 'browser-e2e@example.com';
  const password = 'qa-teacher-password';
  await page.goto('/');
  await page.locator('#login-user').fill(process.env.RX_TEST_ADMIN);
  await page.locator('#login-pass').fill(process.env.RX_TEST_PASSWORD);
  await page.getByRole('button', {name: 'Увійти'}).click();
  await page.getByRole('button', {name: 'Створити нову ліцензію'}).click();
  await page.locator('#school').fill(company);
  await page.locator('#leader_name').fill('Олена Керівник');
  await page.locator('#leader_email').fill(email);
  await page.locator('#country-toggle').click();
  await page.locator('#country-search').fill('Ukraine');
  await page.getByRole('checkbox', {name: 'Ukraine', exact: true}).check();
  await page.locator('#seats').fill('27');
  await page.locator('#duration').click();
  await page.getByRole('option', {name: /Безстроково/}).click();
  await page.getByRole('button', {name: 'Створити', exact: true}).click();

  await expect(page).toHaveURL(/#license\/[0-9a-f-]{36}$/);
  const cardId = page.url().split('/').at(-1);
  await expect(page.getByRole('heading', {name: 'Журнал активності'})).toBeVisible();
  await page.reload();
  await expect(page.getByText('Олена Керівник', {exact:true})).toBeVisible();
  const link = page.getByRole('textbox', {name: 'Одноразове посилання'});
  await expect(link).toBeVisible();
  const setupUrl = await link.inputValue();
  await page.getByRole('link', {name: 'Список ліцензій', exact: true}).first().click();
  const row = page.getByRole('row').filter({hasText: company});

  const context = await browser.newContext({baseURL, viewport: {width: 390, height: 844}});
  try {
    const teacher = await context.newPage();
    await teacher.goto('/teacher/#dashboard');
    await expect(teacher.getByRole('heading', {name: 'Вхід в кабінет викладача'})).toBeVisible();
    const storageNotice = teacher.getByRole('complementary', {name: 'Cookies і кеш'});
    await expect(storageNotice).toBeVisible();
    await storageNotice.locator('summary').click();
    await storageNotice.getByRole('button', {name: 'Правила cookies і зберігання даних'}).click();
    const policy = teacher.getByRole('dialog', {name: 'Правила cookies і зберігання даних'});
    await expect(policy).toContainText('Відповіді API кабінету не кешуються.');
    await policy.getByRole('button', {name: 'Закрити', exact: true}).click();
    const storageDetails = teacher.getByRole('dialog', {name: 'Cookies і кеш'});
    await storageNotice.getByRole('button', {name: 'Відхилити'}).click();
    await expect(storageNotice).toBeHidden();
    await expect.poll(() => teacher.evaluate(() => localStorage.getItem('rx-language'))).toBeNull();
    await teacher.getByRole('button', {name: 'Cookies і кеш', exact: true}).click();
    await storageDetails.getByRole('button', {name: 'Дозволити все'}).click();
    await expect.poll(() => teacher.evaluate(() => localStorage.getItem('rx-language'))).toBe('uk');
    await teacher.getByRole('button', {name: 'Cookies і кеш', exact: true}).click();
    await storageDetails.getByRole('button', {name: 'Відхилити'}).click();
    await expect.poll(() => teacher.evaluate(() => localStorage.getItem('rx-language'))).toBeNull();
    await expect(teacher.getByText('Увійдіть, щоб відкрити дашборд.')).toBeVisible();
    await teacher.getByRole('button', {name: 'Відновити пароль', exact: true}).click();
    const recovery = teacher.getByRole('dialog', {name: 'Відновити пароль'});
    await recovery.getByLabel('Емейл').fill(email);
    await recovery.getByRole('button', {name: 'Далі'}).click();
    await expect(teacher.getByRole('dialog', {name: 'Запит прийнято'})).toBeVisible();
    const activity = await page.request.get(`/api/v1/license-cards/${cardId}/activity`);
    expect(activity.ok()).toBeTruthy();
    expect(await activity.json()).toEqual(expect.arrayContaining([expect.objectContaining({action: 'password_recovery_requested'})]));
    await teacher.goto(setupUrl);
    await teacher.getByLabel('Новий пароль').fill(password);
    await teacher.getByLabel('Повторіть пароль').fill(password);
    await teacher.getByRole('button', {name: 'Зберегти пароль'}).click();
    await teacher.locator('[name=email]').fill(email);
    await teacher.locator('[name=password]').fill(password);
    await teacher.getByRole('checkbox', {name: 'Зберегти цей пристрій'}).check();
    await teacher.getByRole('button', {name: 'Далі', exact: true}).click();
    await expect(teacher.getByLabel('Ім’я', {exact: true})).toHaveValue('Олена');
    await expect(teacher.getByLabel('Прізвище', {exact: true})).toHaveValue('Керівник');
    const role = teacher.getByLabel('Посада');
    await expect(role.locator('option:checked')).toHaveText('Викладач(ка)');
    await expect(role.locator('option')).toHaveText(['Викладач(ка)', 'Старший викладач / старша викладачка', 'Асистент(ка)', 'Завуч(ка)', 'Директор(ка)', 'Інше']);
    await teacher.getByLabel('Ім’я', {exact: true}).fill('Олена');
    await teacher.getByLabel('Прізвище', {exact: true}).fill('Лісова');
    await teacher.getByRole('button', {name: 'Почати роботу'}).click();
    await expect(teacher.locator('.stat .ring strong')).toHaveText(['27', '—', '—']);
    await teacher.reload();
    await expect(storageNotice).toBeHidden();
    await expect(teacher.getByRole('heading', {name: 'Вітаємо, Олена!'})).toBeVisible();
    await expect(teacher.locator('.profile strong')).toHaveText('Олена Лісова');
    const unchangedCard = await page.request.get(`/api/v1/license-cards/${cardId}`);
    expect((await unchangedCard.json()).leader_name).toBe('Олена Керівник');
    const secondDevice = await browser.newContext({baseURL});
    try {
      const returning = await secondDevice.newPage();
      await returning.goto('/teacher/');
      await returning.getByRole('button', {name: 'Відхилити', exact: true}).click();
      await returning.locator('[name=email]').fill(email);
      await returning.locator('[name=password]').fill(password);
      await returning.getByRole('button', {name: 'Далі', exact: true}).click();
      await expect(returning.getByRole('heading', {name: 'Дашборд'})).toBeVisible();
      await expect(returning.getByRole('dialog', {name: 'Раді знайомству!'})).toBeHidden();
      await returning.getByRole('button', {name: 'Редагувати профіль'}).click();
      await expect(returning.getByRole('dialog', {name: 'Ваш профіль'})).toBeVisible();
    } finally {
      await secondDevice.close();
    }
    await expect.poll(() => teacher.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    const authCheck = '**/api/v1/teacher/auth/me';
    await teacher.route(authCheck, route => route.fulfill({status: 503, json: {detail: 'unavailable'}}));
    const temporaryFailure = teacher.waitForResponse(response => response.url().endsWith('/teacher/auth/me') && response.status() === 503);
    await teacher.evaluate(() => dispatchEvent(new Event('focus')));
    await temporaryFailure;
    await expect(teacher.getByRole('heading', {name: 'Вітаємо, Олена!'})).toBeVisible();
    await teacher.unroute(authCheck);

    await teacher.goto('/teacher/#classes');
    await teacher.getByRole('button', {name: 'Створити клас', exact: true}).click();
    const dialog = teacher.getByRole('dialog');
    await dialog.locator('[name=name]').fill('Астрономія 7-А');
    await dialog.getByText('Embedded', {exact: true}).click();
    await dialog.getByText('Фізика', {exact: true}).click();
    await dialog.getByText('Інше', {exact: true}).click();
    await dialog.getByLabel('Вкажіть своє використання').fill('Астрономія');
    await dialog.getByText('8–9', {exact: true}).click();
    await dialog.getByText('Всі', {exact: true}).click();
    await expect(dialog.locator('[name=age_categories]:checked')).toHaveCount(6);
    await dialog.getByText('16+', {exact: true}).click();
    await expect(dialog.locator('[name=all_ages]')).not.toBeChecked();
    await dialog.getByText('16+', {exact: true}).click();
    await expect(dialog.locator('[name=all_ages]')).toBeChecked();
    await dialog.getByRole('button', {name: 'Створити клас', exact: true}).click();
    await expect(teacher.getByText('Астрономія 7-А', {exact: true})).toBeVisible();
    const menu = teacher.locator('.class-table-wrap .menu');
    await menu.locator('summary').click();
    await expect(menu.locator('.dropdown')).toBeVisible();
    await expect.poll(async () => (await menu.locator('.dropdown').boundingBox()).x + (await menu.locator('.dropdown').boundingBox()).width).toBeLessThanOrEqual(390);
    const menuBox = await menu.locator('.dropdown').boundingBox();
    expect(menuBox.x).toBeGreaterThanOrEqual(0);
    expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(390);
    await menu.locator('summary').click();
    const settingsResponse = await context.request.get('/api/v1/teacher/class-settings');
    expect(settingsResponse.ok()).toBeTruthy();
    expect(await settingsResponse.json()).toEqual([{
      class_id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      usage: ['embedded', 'physics', 'other'], custom_usage: 'Астрономія',
      age_categories: ['under_8', '8_9', '10_11', '12_13', '14_15', '16_plus'],
    }]);
    await teacher.getByRole('link', {name: /Астрономія 7-А/}).click();
    await teacher.getByRole('button', {name: 'Додати учня', exact: true}).click();
    await teacher.getByText('Імпорт списку').click();
    await teacher.getByLabel('CSV або таблиця').fill('Анна,Лісова\nОлег,Коваль');
    await expect(teacher.locator('[data-import-preview]')).toContainText('Анна Лісова');
    await teacher.getByRole('dialog').getByRole('button', {name: 'Додати учня', exact: true}).click();
    await expect(teacher.getByRole('link', {name: 'Анна Лісова'})).toBeVisible();
    await expect(teacher.locator('.student')).toHaveCount(2);
    await expect(teacher.locator('.class-capacity')).toHaveText('Можна додати ще: 18');
    const classResult = await context.request.get('/api/v1/teacher/classes');
    const storedClass = (await classResult.json()).items[0];
    const studentResult = await context.request.get('/api/v1/teacher/classes/' + storedClass.id + '/students');
    const storedStudent = (await studentResult.json()).items.find(student => student.first_name === 'Анна');
    const join = await context.request.post('/api/v1/unity/sessions', {data:{pin:storedClass.pin, student_id:storedStudent.id}});
    expect(join.status()).toBe(201);
    const session = await join.json();
    await expect(teacher.locator('.presence-notice').filter({hasText:'увійшов / увійшла в гру'})).toContainText('Анна Лісова',{timeout:8000});
    const leave = await context.request.delete('/api/v1/unity/sessions', {headers:{Authorization:'Bearer ' + session.token}});
    expect(leave.status()).toBe(204);
    await expect(teacher.locator('.presence-notice').filter({hasText:'вийшов / вийшла з гри'})).toContainText('Анна Лісова',{timeout:8000});
    for (const dismiss of await teacher.locator('.notice-dismiss').all()) await dismiss.click();
    await expect(teacher.locator('.presence-notice')).toHaveCount(0);
    await teacher.getByRole('button',{name:'Сповіщення',exact:true}).click();
    await expect(teacher.getByRole('dialog').locator('.notification-history-item')).toHaveCount(2);
    await teacher.getByRole('dialog').getByRole('button',{name:'Закрити'}).click();

    await expect(teacher.locator('.student').first().locator('.level')).toHaveCount(16);
    const anna = teacher.locator('.student').filter({hasText: 'Анна Лісова'});
    await anna.locator('.level').first().click();
    await expect(teacher.getByRole('dialog')).toBeHidden();
    await anna.locator('.level-popover').first().getByRole('button', {name: 'Відкрити рівень', exact: true}).click();
    await expect(anna.locator('.level').first()).toHaveClass(/open/);
    await teacher.getByRole('link', {name: 'Анна Лісова'}).click();
    await expect(teacher.locator('.student-statistics strong').first()).toHaveText('1 / 16');
    await teacher.getByRole('button', {name:'Редагувати',exact:true}).click();
    await teacher.getByRole('dialog').getByLabel('Ім’я', {exact:true}).fill('Анна-Марія');
    await teacher.getByRole('dialog').getByRole('button', {name:'Зберегти зміни'}).click();
    await expect(teacher.getByRole('heading', {name:'Анна-Марія Лісова'})).toBeVisible();
    await teacher.getByRole('link', {name:'До класу',exact:true}).click();
    await teacher.getByLabel('Рівень для всіх учнів').selectOption('3');
    await teacher.getByRole('button', {name:'Відкрити всім',exact:true}).click();
    await expect(teacher.locator('.student .level.open')).toHaveCount(3);
    await teacher.getByRole('button', {name:'Закрити всі рівні',exact:true}).click();
    await teacher.getByRole('dialog').getByRole('button', {name:'Закрити всі рівні',exact:true}).click();
    await expect(teacher.locator('.student .level.open')).toHaveCount(0);
    await teacher.getByRole('searchbox', {name: 'Ім’я, прізвище або ID'}).fill('Коваль');
    await expect(teacher.locator('#student-search-results').getByRole('link', {name: /Олег Коваль/})).toBeVisible();
    await teacher.getByRole('searchbox').press('ArrowDown');
    await expect(teacher.locator('#student-search-results a')).toBeFocused();
    await teacher.locator('#student-search-results a').press('Enter');
    await expect(teacher.getByRole('heading', {name:'Астрономія 7-А',exact:true})).toBeVisible();
    await teacher.goto('/teacher/#dashboard');

    await row.getByRole('button', {name: /Дії з ліцензією/}).click();
    await page.getByRole('menuitem', {name: 'Редагувати'}).click();
    await page.locator('#seats').fill('63');
    await page.getByRole('button', {name: 'Зберегти зміни'}).click();
    await expect(page.getByRole('heading', {name: 'Картка ліцензії'})).toBeVisible();
    await page.getByRole('link', {name: 'Список ліцензій', exact: true}).first().click();
    await expect(row.getByText('63 місць')).toBeVisible();
    await teacher.evaluate(() => dispatchEvent(new Event('focus')));
    await expect(teacher.locator('.stat .ring strong')).toHaveText(['63', '—', '—']);

    await row.getByRole('button', {name: /Дії з ліцензією/}).click();
    await page.getByRole('menuitem', {name: 'Видалити'}).click();
    await page.getByRole('button', {name: 'Так, видалити'}).click();
    await expect(row.getByText('Видалена')).toBeVisible();
    await teacher.evaluate(() => dispatchEvent(new Event('focus')));
    await expect(teacher.getByRole('heading', {name: 'Вхід в кабінет викладача'})).toBeVisible();
  } finally {
    await context.close();
  }
});

test('card form accepts identical contact emails and reports duplicates', async ({page}) => {
  const email = 'contacts-e2e@example.com';
  await page.goto('/');
  await page.locator('#login-user').fill(process.env.RX_TEST_ADMIN);
  await page.locator('#login-pass').fill(process.env.RX_TEST_PASSWORD);
  await page.getByRole('button', {name:'Увійти'}).click();
  await page.getByRole('button', {name:'Створити нову ліцензію'}).click();
  await page.locator('#school').fill('Contact Academy');
  await page.locator('#leader_name').fill('Марія Замовник');
  await page.locator('#leader_email').fill(email);
  await page.locator('#country-toggle').click();
  await page.locator('#country-search').fill('ukra');
  await page.getByRole('checkbox', {name:'Ukraine', exact:true}).check();
  await page.locator('#country-toggle').click();
  await page.getByRole('button', {name:'Додати отримувача ліцензії'}).click();
  await page.locator('#recipient_name').fill('Марія Отримувач');
  await page.locator('#recipient_email').fill(email);
  await page.locator('#seats').fill('12');
  await page.locator('#duration').click();
  await page.getByRole('option', {name:/Безстроково/}).click();
  await page.getByRole('button', {name:'Створити', exact:true}).click();
  await expect(page).toHaveURL(/#license\/[0-9a-f-]{36}$/);
  await expect(page.getByText('Марія Отримувач', {exact:true})).toBeVisible();
  await expect(page.getByText('Надіслано', {exact:false}).first()).toBeVisible();
  await page.getByRole('link', {name:'Список ліцензій', exact:true}).first().click();
  await page.getByRole('button', {name:'Створити нову ліцензію'}).click();
  await page.locator('#school').fill('Other Academy');
  await page.locator('#leader_name').fill('Інший Замовник');
  await page.locator('#leader_email').fill(email);
  await page.locator('#country-toggle').click();
  await page.locator('#country-search').fill('Ukraine');
  await page.getByRole('checkbox', {name:'Ukraine', exact:true}).check();
  await page.locator('#country-toggle').click();
  await page.locator('#seats').fill('10');
  await page.locator('#duration').click();
  await page.getByRole('option', {name:/Безстроково/}).click();
  await page.getByRole('button', {name:'Створити', exact:true}).click();
  await expect(page.locator('#leader_email-error')).not.toBeEmpty();
  await expect(page.locator('#school')).toHaveValue('Other Academy');
});

test('card displays local messages, retries failure, and protects direct detail access', async ({page, browser, baseURL}) => {
  await page.goto('/');
  await page.locator('#login-user').fill(process.env.RX_TEST_ADMIN);
  await page.locator('#login-pass').fill(process.env.RX_TEST_PASSWORD);
  await page.getByRole('button', {name:'Увійти'}).click();
  await expect(page.getByRole('heading', {name:'Список ліцензій', exact:true})).toBeVisible();
  const response = await page.request.post('/api/v1/license-cards', {data: {
    company:'Local Mail Academy', leader_name:'Олена Замовник', leader_email:'localmail@example.com',
    countries:['UA'], seats:10, duration:'perpetual',
  }});
  expect(response.status()).toBe(201);
  const card = await response.json();
  const uuid = card.uuid;
  await page.goto('/#license/' + uuid);
  await expect(page.getByRole('heading', {name:'Листи'})).toBeVisible();
  const link = page.getByLabel('Одноразове посилання');
  await expect(link).toHaveValue(new RegExp('^' + baseURL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '/teacher/#setup/'));
  await expect(page.getByRole('heading', {name:'Журнал активності'})).toBeVisible();

  const data = await (await page.request.get('/api/v1/license-cards/' + uuid + '/messages')).json();
  await page.route('**/license-cards/' + uuid + '/messages', async route => {
    await route.fulfill({json: data.map(item => ({...item, status:'failed', error:'Тестова помилка'}))});
  });
  let retried = false;
  await page.route('**/messages/*/retry', async route => {
    retried = true;
    await route.fulfill({json:{...data[0], status:'sent'}});
  });
  await page.reload();
  await expect(page.getByText('Причина: Тестова помилка')).toBeVisible();
  await page.getByRole('button', {name:'Повторити надсилання'}).click();
  await expect.poll(() => retried).toBe(true);

  const other = await browser.newContext({baseURL});
  try {
    const anonymous = await other.newPage();
    await anonymous.goto('/#license/' + uuid);
    await expect(anonymous.getByRole('heading', {name:'Вхід до панелі'})).toBeVisible();
    await expect(anonymous.getByText('localmail@example.com')).toHaveCount(0);
  } finally {
    await other.close();
  }
});

test('switching from perpetual to a calendar date requires an actual date', async ({page}) => {
  await page.goto('/');
  await page.locator('#login-user').fill(process.env.RX_TEST_ADMIN);
  await page.locator('#login-pass').fill(process.env.RX_TEST_PASSWORD);
  await page.getByRole('button', {name:'Увійти'}).click();
  await page.getByRole('button', {name:'Створити нову ліцензію'}).click();
  await page.locator('#school').fill('Calendar Academy');
  await page.locator('#leader_name').fill('Іван Замовник');
  await page.locator('#leader_email').fill('calendar-test@example.com');
  await page.locator('#country-toggle').click();
  await page.getByRole('checkbox', {name:'Ukraine', exact:true}).check();
  await page.locator('#country-toggle').click();
  await page.locator('#seats').fill('20');
  await page.locator('#duration').click();
  await page.getByRole('option', {name:/Безстроково/}).click();
  await page.getByRole('radio', {name:'Вибрати кінцеву дату'}).check();
  await expect(page.getByRole('dialog', {name:'Календар'})).toBeVisible();
  await expect(page.locator('#date')).toHaveValue('');
  await page.getByRole('button', {name:'Створити', exact:true}).click();
  await expect(page.locator('#date-error')).toContainText('ДД.ММ.РРРР');
  await expect(page).toHaveURL(/#create$/);
  await expect(page.locator('#date')).toHaveAttribute('aria-invalid', 'true');
});

test('country picker and international phone formatting preserve input', async ({page}) => {
  await page.goto('/');
  await page.locator('#login-user').fill(process.env.RX_TEST_ADMIN);
  await page.locator('#login-pass').fill(process.env.RX_TEST_PASSWORD);
  await page.getByRole('button', {name:'Увійти'}).click();
  await page.getByRole('button', {name:'Створити нову ліцензію'}).click();
  const phone = page.locator('#leader_phone');
  await expect(phone).not.toHaveAttribute('placeholder', '+380');
  await phone.fill('+380501234567');
  await expect(phone).toHaveValue('+380 50 123 4567');
  await expect(page.locator('#phone-country')).toHaveText('🇺🇦');
  await phone.fill('+49 30 123456');
  await phone.blur();
  await expect(phone).toHaveValue('+49 30 123456');
  await expect(page.locator('#phone-country')).toHaveText('🇩🇪');
  await page.locator('#country-toggle').click();
  await page.getByLabel('Пошук країни').fill('ukra');
  await page.getByRole('checkbox', {name:'Ukraine', exact:true}).check();
  await expect(page.locator('#countries-selected')).toContainText('Ukraine');
  await page.getByLabel('Пошук країни').fill('poland');
  await page.getByRole('checkbox', {name:'Poland', exact:true}).check();
  await expect(page.locator('#countries-selected')).toContainText('Poland');
  await page.locator('#country-toggle').click();
  await phone.fill('123456789');
  await expect(phone).toHaveValue('123456789');
  await expect(page.locator('#phone-country')).toBeHidden();
  await page.getByRole('radio', {name:'Вибрати кінцеву дату'}).check();
  await expect(page.locator('#term-date')).toBeVisible();
});

test('recipient button remains inside the form on narrow mobile', async ({page}) => {
  await page.setViewportSize({width: 320, height: 720});
  await page.goto('/');
  await page.locator('#login-user').fill(process.env.RX_TEST_ADMIN);
  await page.locator('#login-pass').fill(process.env.RX_TEST_PASSWORD);
  await page.getByRole('button', {name:'Увійти'}).click();
  await page.getByRole('button', {name:'Створити нову ліцензію'}).click();
  const button = page.getByRole('button', {name:'Додати отримувача ліцензії'});
  const card = page.locator('.form-surface');
  const [buttonBox, cardBox] = await Promise.all([button.boundingBox(), card.boundingBox()]);
  expect(buttonBox.x + buttonBox.width).toBeLessThanOrEqual(cardBox.x + cardBox.width);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await button.click();
  await expect(page.getByRole('heading', {name:'Контакти отримувача ліцензії'})).toBeVisible();
});

for (const viewport of [{width: 390, height: 640}, {width: 1440, height: 900}]) {
test(`activity log shows newest first and keeps creation details concise at ${viewport.width}px`, async ({page}) => {
  await page.setViewportSize(viewport);
  await page.goto('/');
  await page.locator('#login-user').fill(process.env.RX_TEST_ADMIN);
  await page.locator('#login-pass').fill(process.env.RX_TEST_PASSWORD);
  await page.getByRole('button', {name:'Увійти'}).click();
  await expect(page.getByRole('heading', {name:'Список ліцензій', exact:true})).toBeVisible();
  const response = await page.request.post('/api/v1/license-cards', {data:{
    company:'History Academy', leader_name:'Test Leader', leader_email:`history-${viewport.width}@example.com`,
    countries:['UA'], seats:12, duration:'perpetual',
  }});
  expect(response.status()).toBe(201);
  const card = await response.json();
  const events = [
    {action:'created', actor_login:'creator', occurred_at:'2026-11-20T10:00:00Z', changes:{
      company:{old:null,new:'Original Academy'}, seats:{old:null,new:12},
      leader_email:{old:null,new:'private@example.com'}, countries:{old:null,new:['UA']},
    }},
    ...Array.from({length:18}, (_, index) => ({
      action:'updated', actor_login:'editor', occurred_at:new Date(Date.UTC(2026,10,21,0,index)).toISOString(),
      changes:{seats:{old:index, new:index+1}},
    })),
  ];
  await page.route('**/license-cards/' + card.uuid + '/activity', route => route.fulfill({json:events}));
  await page.goto('/#license/' + card.uuid);
  const log = page.getByRole('region', {name:'Журнал активності'});
  const items = log.locator('article');
  await expect(items.first()).toContainText('Дані змінено');
  await expect(items.first()).toContainText('18');
  const created = items.last();
  await expect(created).not.toContainText('creator');
  const header = created.locator('.activity-log-header');
  await expect(header.locator('time')).toHaveCSS('font-weight', '700');
  const layout = await header.evaluate(element => ({
    action:element.querySelector('h3').getBoundingClientRect().top,
    date:element.querySelector('time').getBoundingClientRect().top,
  }));
  expect(Math.abs(layout.action - layout.date)).toBeLessThan(5);
  await expect(created).toContainText('Компанія: Original Academy');
  await expect(created).toContainText('Кількість місць: 12');
  await expect(created).not.toContainText('private@example.com');
  await expect(created).not.toContainText('Країни');
  const dimensions = await log.evaluate(element => ({
    scroll:element.scrollHeight, client:element.clientHeight,
    card:element.parentElement.getBoundingClientRect().height, viewport:window.innerHeight,
  }));
  expect(dimensions.scroll).toBeGreaterThan(dimensions.client);
  expect(dimensions.card).toBeLessThanOrEqual(dimensions.viewport);
  await log.focus();
  await log.press('End');
  await expect(created).toBeInViewport();
});

}
