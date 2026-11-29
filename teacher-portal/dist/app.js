const $=s=>document.querySelector(s), app=$('#app'), modal=$('#modal');
const paths={sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',moon:'<path d="M20.8 13A9 9 0 0 1 11 3.2 9 9 0 1 0 20.8 13Z"/>',grid:'<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',classes:'<path d="M4 6h16v14H4zM8 3v6m8-6v6M4 11h16m-11 4h2m2 0h2"/>',logout:'<path d="M9 4H4v16h5m5-13 5 5-5 5m-6-5h13"/>',bell:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',chevron:'<path d="m6 9 6 6 6-6"/>',copy:'<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V3H3v13h5"/>',more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',plus:'<path d="M12 5v14M5 12h14"/>',close:'<path d="m6 6 12 12M6 18 18 6"/>',menu:'<path d="M4 6h16M4 12h16M4 18h16"/>',panelRight:'<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16m3-11 3 3-3 3"/>',panel:'<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16m6-11-3 3 3 3"/>',edit:'<path d="m15 4 5 5M4 20l5-1L21 7l-5-5L4 14Z"/>',check:'<path d="m5 12 4 4L19 6"/>',mail:'<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m3 7 9 7 9-7"/>',trophy:'<path d="M8 3h8v7a4 4 0 0 1-8 0ZM8 5H4v3a4 4 0 0 0 4 4m8-7h4v3a4 4 0 0 1-4 4m-4 2v5m-5 2h10"/>',bolt:'<path d="m13 2-9 12h7l-1 8 10-13h-7Z"/>',code:'<path d="m8 7-5 5 5 5m8-10 5 5-5 5m-3-14-2 18"/>',atom:'<ellipse cx="12" cy="12" rx="10" ry="4"/><ellipse cx="12" cy="12" rx="4" ry="10" transform="rotate(30 12 12)"/><circle cx="12" cy="12" r="1"/>',star:'<path d="m12 3 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1Z"/>'};
const icon=n=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[n]||paths.grid}</svg>`;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const read=(k,f)=>{try{return JSON.parse(localStorage.getItem(k))??f}catch{return f}};
const normalizePersonName=value=>String(value??'').trim().replace(/\s+/gu,' ').replace(/(^|[\s-])\p{L}/gu,letter=>letter.toLocaleUpperCase('uk-UA'));

let teacher = null;
let profile = null, classes = [], expanded = new Set();
let theme = (rememberPreferences() && localStorage.getItem('rx-theme')) || 'light';
let collapsed = false, mobile = false, page = 1, currentRoute = '';
let authMessage = '', authBusy = false, accessRevision = 0;
let migrationWarning = '';
const subjects = ['Embedded', 'Фізика', 'Математика'];
const roles = ['Викладач', 'Старший викладач', 'Асистент', 'Завуч', 'Директор', 'Інше'];
const ukrainianRoleLabels = {
  'Викладач': 'Викладач(ка)',
  'Старший викладач': 'Старший викладач / старша викладачка',
  'Асистент': 'Асистент(ка)',
  'Завуч': 'Завуч(ка)',
  'Директор': 'Директор(ка)',
};
const roleLabel = role => language === 'uk' ? ukrainianRoleLabels[role] ?? role : t(role);

function setTeacher(access) {
  if (access?.id !== teacher?.id) {
    if (typeof resetNotifications === 'function') resetNotifications(access?.id || null);
    profile = access ? read('rx-profile:' + access.id, null) : null;
    classes = [];
    expanded = new Set(classes.slice(0, 1).map(c => c.id));
    page = 1;
    mobile = false;
    if (modal.open) closeModal();
  }
  teacher = access;
  if (teacher && typeof pollNotifications === 'function') pollNotifications();
}

function save() {}

function saveProfile() {
  if (teacher) localStorage.setItem('rx-profile:' + teacher.id, JSON.stringify(profile));
}
function toast(msg){$('#toast').textContent=msg;$('#toast').classList.add('show');clearTimeout(window.toastTimer);window.toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),3000)}
function applyTheme(){document.body.classList.toggle('dark',theme==='dark')}applyTheme();
const logo=()=>ui`<a class="logo" href="#dashboard" aria-label="Robocode XR — Дашборд"><span>RobocodeXR</span></a>`;
const themeButton=()=>ui`<button class="icon" data-action="theme" aria-label="${theme==='dark'?t('Увімкнути світлу тему'):t('Увімкнути темну тему')}" title="Змінити тему">${icon(theme==='dark'?'sun':'moon')}</button>`;
const initials=()=>profile?ui`${profile.first[0]||''}${profile.last[0]||''}`.toLocaleUpperCase('uk-UA'):'ВК';
const online=c=>c.students.filter(s=>s.online).length;
const ring=(value,total,color='#1646fe',label=value)=>ui`<div class="ring" role="img" aria-label="${label === '—' ? esc(t('Дані з гри ще недоступні')) : ui`${esc(label)} із ${total}`}"><svg viewBox="0 0 100 100"><circle class="track" cx="50" cy="50" r="43"/><circle cx="50" cy="50" r="43" stroke="${color}" stroke-dasharray="${Math.min(1,total?value/total:0)*270.18} 270.18" stroke-linecap="${value ? 'round' : 'butt'}"/></svg><strong>${esc(label)}</strong></div>`;
function pagination(total){const pages=Math.max(1,Math.ceil(total/10));page=Math.min(page,pages);return ui`<div class="pagination"><span>${total?ui`${(page-1)*10+1}–${Math.min(page*10,total)} із ${total} класів`:t('Немає класів')}</span><nav class="pages" aria-label="Пагінація"><button data-page="${page-1}" ${page===1?'disabled':''} aria-label="Попередня сторінка">‹</button>${Array.from({length:pages},(_,i)=>ui`<button class="${page===i+1?'current':''}" ${page===i+1?'aria-current="page"':''} data-page="${i+1}">${i+1}</button>`).join('')}<button data-page="${page+1}" ${page===pages?'disabled':''} aria-label="Наступна сторінка">›</button></nav></div>`}
function route(){const raw=location.hash.slice(1)||'login';if(raw!==currentRoute){page=1;currentRoute=raw}return raw}
function render(){applyLanguage();renderStorageNotice();const r=route();page=Math.min(page,Math.max(1,Math.ceil(classes.length/10)));applyTheme();if(r.startsWith('setup/')){renderPasswordSetup();return}if(r==='login'||!teacher){renderLogin();return}const c=r.startsWith('class/')?classes.find(c=>c.id===r.split('/')[1]):null;const student=r.startsWith('student/')?classes.flatMap(item=>item.students).find(item=>item.id===r.split('/')[1]):null;const title=r==='classes'?t('Керування класами'):student?student.name:c?c.name:r.startsWith('class/')?t('Клас не знайдено'):t('Дашборд');const p=profile||{first:t('Ваше'),last:t('ім’я'),role:'Викладач'};app.innerHTML=ui`<div class="shell ${collapsed?'collapsed':''} ${mobile?'mobile-open':''}"><aside id="teacher-sidebar" class="sidebar" aria-label="Основна навігація">${logo()}<div class="profile"><button class="avatar" data-action="avatar" aria-label="Змінити аватар">${profile?.avatar?ui`<img src="${esc(profile.avatar)}" alt="Аватар викладача">`:esc(initials())}<span class="edit-avatar">${icon('edit')}</span></button><button class="icon more" data-action="profile" aria-label="Редагувати профіль" title="Редагувати профіль">${icon('more')}</button><strong>${esc(p.first)} ${esc(p.last)}</strong><small>${esc(roleLabel(p.role))}</small></div><nav class="nav"><a href="#dashboard" class="${r==='dashboard'?'active':''}">${icon('grid')}<span>Дашборд</span></a><a href="#classes" class="${r==='classes'||c||student?'active':''}">${icon('classes')}<span>Керування класами</span></a></nav><div class="side-bottom"><div class="side-note"><strong>Навчання починається тут</strong>Відкривайте нові можливості разом із Robocode XR.</div><button class="logout" data-action="logout" aria-label="Вийти з кабінету" title="Вийти з кабінету">${icon('logout')}<span>Вихід</span></button><button class="collapse" data-action="collapse" aria-label="${collapsed?t('Розгорнути меню'):t('Згорнути меню')}" title="${collapsed?t('Розгорнути меню'):t('Згорнути меню')}">${icon(collapsed?'panelRight':'panel')} <span>Згорнути меню</span></button></div></aside><button class="sidebar-backdrop" type="button" data-action="dismiss-sidebar" aria-label="Згорнути меню" tabindex="-1"></button><div class="main"><header class="topbar"><div class="row"><button class="icon mobile-menu" data-action="mobile" aria-controls="teacher-sidebar" aria-expanded="${mobile}" aria-label="Відкрити меню">${icon('menu')}</button><nav class="breadcrumbs" aria-label="Навігаційний шлях"><a href="#dashboard">Кабінет викладача</a><span>/</span>${c||student?uiText('<a href="#classes">Керування класами</a><span>/</span>'):''}${student?ui`<a href="#class/${student.class_id}">${esc(classes.find(item=>item.id===student.class_id)?.name || '')}</a><span>/</span>`:''}<span aria-current="page">${esc(title)}</span></nav></div><div class="top-actions">${studentSearchField()}<button class="icon" data-action="notifications" aria-label="Сповіщення">${icon('bell')}</button>${languageMenu()}${themeButton()}</div></header><main class="content">${migrationWarning ? `<p class="migration-warning" role="alert">${esc(migrationWarning)}</p>` : ''}${r==='classes'?renderClasses():student?renderStudent(student):c?renderClass(c):r.startsWith('class/')?uiText('<div class="empty"><h1>Клас не знайдено</h1><p>Його могли видалити.</p><a class="secondary" href="#classes">До списку класів</a></div>'):renderDashboard()}<footer class="footer"><span>RobocodeXR 2026</span><button type="button" class="storage-link" data-action="storage-details">Cookies і кеш</button></footer></main></div></div>`;if(typeof renderNotificationBadge==='function')renderNotificationBadge();}

const authErrors = {
  invalid_credentials: 'Неправильна пошта або пароль.',
  inactive_license: 'Для цієї пошти немає активної ліцензії. Зверніться до адміністратора.',
  too_many_attempts: 'Забагато спроб. Спробуйте за кілька хвилин.',
  invalid_password_link: 'Посилання недійсне. Попросіть адміністратора створити нове.',
};
const serviceUnavailable = 'Кабінет тимчасово недоступний. Спробуйте ще раз.';

function teacherApi(path, method = 'GET', payload) {
  return requestTeacherApi('auth/' + path, method, payload);
}

async function loadServerClasses() {
  const owner = teacher?.id;
  if (!owner) return;
  const legacyKey = 'rx-classes:' + owner;
  const legacy = read(legacyKey, []);
  if (legacy.length && !localStorage.getItem('rx-classes-imported:' + owner)) {
    try {
      await requestTeacherApi('classes/import', 'POST', legacy);
      localStorage.setItem('rx-classes-imported:' + owner, '1');
      migrationWarning = '';
    } catch {
      migrationWarning = t('Локальні класи не вдалося перенести. Дані залишилися у браузері.');
    }
  }
  const loaded = [];
  for (let offset = 0; ; offset += 100) {
    const result = await requestTeacherApi('classes?limit=100&offset=' + offset);
    loaded.push(...result.items);
    if (loaded.length >= result.total || result.items.length === 0) break;
  }
  const settings = await requestTeacherApi('class-settings');
  const hydrated = await Promise.all(loaded.map(async item => {
    const students = [];
    for (let offset = 0; ; offset += 100) {
      const result = await requestTeacherApi('classes/' + item.id + '/students?limit=100&offset=' + offset);
      students.push(...result.items);
      if (students.length >= result.total || result.items.length === 0) break;
    }
    return {...item, settings: settings.find(setting => setting.class_id === item.id),
      completed: 0, students: students.map(student => ({...student,
        name: student.first_name + ' ' + student.last_name,
        online: Boolean(student.presence), done: [student.levels.filter(level => level.completed).length, 0, 0],
        access: [student.levels.map(level => level.is_open), Array(16).fill(false), Array(16).fill(false)]}))};
  }));
  if (teacher?.id === owner) { classes = hydrated; render(); }
}

function classSettingsApi(classId, method, payload) {
  return requestTeacherApi('class-settings/' + encodeURIComponent(classId), method, payload);
}

async function requestTeacherApi(path, method, payload) {
  const response = await fetch('/api/v1/teacher/' + path, {
    method,
    credentials: 'same-origin',
    headers: payload === undefined ? undefined : {'Content-Type': 'application/json'},
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  if (response.status === 204) return;
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    const classErrors = {class_quota_exceeded:'Недостатньо вільних місць у ліцензії.', class_below_student_count:'Кількість місць менша за кількість учнів.', class_capacity_exceeded:'У класі недостатньо вільних місць.', legacy_students_require_manual_migration:'Локальні дані містять учнів і потребують перенесення. Дані збережено в браузері.'};
    const error = new Error(classErrors[result?.detail] || authErrors[result?.detail] || (response.status === 422 ?
      'Перевірте введені дані.' : serviceUnavailable));
    error.status = response.status;
    throw error;
  }
  return result;
}

function renderAuthPanel(title, description, form) {
  app.innerHTML = ui`<main class="login"><header class="login-head">${logo()}
    <div class="top-actions">${languageMenu()}${themeButton()}</div></header>
    <div class="login-content"><section class="auth-panel">
      <h1>${esc(t(title))}</h1><p>${esc(t(description))}</p>${form}
    </section></div><footer class="login-footer"><span>RobocodeXR 2026</span>
      <button type="button" class="storage-link" data-action="storage-details">Cookies і кеш</button></footer></main>`;
}

function renderLogin() {
  renderAuthPanel('Вхід в кабінет викладача', 'Ваші класи, уроки та нові відкриття — в одному місці.', ui`
    <form id="login-form" class="auth-form">
      <label class="field">Емейл<input name="email" type="email" maxlength="254"
        placeholder="teacher@school.ua" required autocomplete="username"></label>
      <label class="field">Пароль<input name="password" type="password" maxlength="1024"
        placeholder="Введіть пароль" required autocomplete="current-password"></label>
      <div class="auth-lower"><label class="check"><input name="remember" type="checkbox"
        ${localStorage.getItem('rx-remember') ? 'checked' : ''}>Зберегти цей пристрій</label>
        <button type="button" data-action="recover">Відновити пароль</button></div>
      <div class="auth-error" role="alert">${esc(t(authMessage))}</div>
      <button class="primary auth-next" type="submit" ${authBusy ? 'disabled' : ''}>Далі</button>
    </form>`);
  const form = $('#login-form');
  if (localStorage.getItem('rx-remember')) {
    $('#login-form [name=email]').value = localStorage.getItem('rx-email') || '';
  }
  form.onsubmit = submitLogin;
}

function setAuthMessage(message) {
  authMessage = message;
  const element = $('.auth-error');
  if (element) element.textContent = t(message);
}

function setAuthBusy(busy) {
  authBusy = busy;
  const button = $('.auth-form button[type=submit]');
  if (button) button.disabled = busy;
}

async function submitLogin(event) {
  event.preventDefault();
  if (authBusy) return;
  const fields = new FormData(event.currentTarget);
  const remember = fields.has('remember');
  ++accessRevision;
  setAuthMessage('');
  setAuthBusy(true);
  try {
    const access = await teacherApi('login', 'POST', {
      email: fields.get('email').trim(), password: fields.get('password'), remember,
    });
    if (remember) {
      localStorage.setItem('rx-remember', '1');
      localStorage.setItem('rx-email', access.email);
    } else {
      localStorage.removeItem('rx-remember');
      localStorage.removeItem('rx-email');
    }
    setTeacher(access);
    await loadServerClasses();
    if (location.hash !== '#dashboard') history.pushState(null, '', '#dashboard');
    render();
    window.scrollTo(0, 0);
    if (access.first_login && !profile) profileModal(true);
  } catch (error) {
    setAuthMessage(error.status ? error.message : serviceUnavailable);
    $('#login-form')?.reset();
    const form = $('#login-form');
    if (form) {
      form.elements.email.value = fields.get('email');
      form.elements.remember.checked = remember;
      form.elements.password.focus();
    }
  } finally {
    setAuthBusy(false);
  }
}

function renderPasswordSetup() {
  renderAuthPanel('Створення пароля', 'Встановіть пароль із щонайменше 12 символів.', ui`
    <form id="password-form" class="auth-form">
      <label class="field">Новий пароль<input type="password" name="password" required minlength="12"
        maxlength="1024" autocomplete="new-password"></label>
      <label class="field">Повторіть пароль<input type="password" name="confirmation" required minlength="12"
        maxlength="1024" autocomplete="new-password"></label>
      <div class="auth-error" role="alert">${esc(t(authMessage))}</div>
      <a href="#login" class="auth-back">До входу</a>
      <button class="primary auth-next" type="submit" ${authBusy ? 'disabled' : ''}>Зберегти пароль</button>
    </form>`);
  $('#password-form').onsubmit = submitPassword;
}

async function submitPassword(event) {
  event.preventDefault();
  if (authBusy) return;
  const fields = new FormData(event.currentTarget);
  const password = fields.get('password');
  if (password !== fields.get('confirmation')) {
    setAuthMessage('Паролі мають збігатися.');
    return;
  }
  const token = route().slice('setup/'.length);
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
    setAuthMessage(authErrors.invalid_password_link);
    return;
  }
  ++accessRevision;
  setAuthMessage('');
  setAuthBusy(true);
  try {
    await teacherApi('password', 'POST', {token, password});
    setTeacher(null);
    history.replaceState(null, '', '#login');
    render();
    toast(t('Пароль збережено. Тепер увійдіть.'));
  } catch (error) {
    setAuthMessage(error.status ? error.message : serviceUnavailable);
  } finally {
    setAuthBusy(false);
  }
}

function navigateTo(page) {
  if (location.hash === '#' + page) render();
  else location.hash = page;
}

const storageChoiceActions = () => ui`<details class="storage-categories"><summary>${t('Детальніше')}</summary>
<label><input type="checkbox" checked disabled> Необхідні — вхід, безпека, робота кабінету</label>
<label><input type="checkbox" name="storage-preferences" ${rememberPreferences()?'checked':''}> Налаштування — запам’ятовувати мову й тему</label>
<p>Аналітика та маркетинг не використовуються.</p>
<button type="button" class="storage-link policy-link" data-action="cookie-policy">Правила cookies і зберігання даних</button></details>
<button type="button" class="secondary" data-storage-choice="essential">Відхилити</button>
<button type="button" class="secondary" data-storage-choice="selected">Дозволити вибране</button>
<button type="button" class="secondary" data-storage-choice="preferences">Дозволити все</button>`;

function renderStorageNotice() {
  const notice = $('#storage-notice');
  const shouldHide = storageChoice === 'essential' || rememberPreferences();
  if (shouldHide) {
    if (!notice.hidden && notice.animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      notice.getAnimations().forEach(animation => animation.cancel());
      notice.animate([{opacity: 1, transform: 'translateY(0)'}, {opacity: 0, transform: 'translateY(12px)'}],
        {duration: 180, easing: 'ease-in', fill: 'forwards'}).finished.then(() => {
          notice.hidden = true;
        }).catch(() => {});
    } else notice.hidden = true;
    return;
  }
  notice.getAnimations?.().forEach(animation => animation.cancel());
  notice.hidden = false;
  notice.innerHTML = ui`<div><h2 id="storage-notice-title">Cookies і кеш</h2>
    <p>Кабінет використовує cookie для входу та сховище браузера для роботи. За вашим вибором він може запам’ятати мову й тему. Рекламних і аналітичних cookies немає.</p></div>
    <div class="storage-actions">
      
      ${storageChoiceActions()}
    </div>`;
}

document.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (button?.dataset.action === 'cookie-policy') { openCookiePolicy(); return; }
  const requested = button?.dataset.storageChoice;
  const container = button?.closest('#storage-notice, dialog');
  const choice = requested === 'selected'
    ? (container?.querySelector('[name="storage-preferences"]')?.checked ? 'preferences' : 'essential')
    : requested;
  if (choice === 'essential' || choice === 'preferences') {
    storageChoice = choice;
    localStorage.setItem(storageChoiceKey, choice);
    localStorage.setItem('rx-storage-choice-record', JSON.stringify({
      version: 2, preferences: choice === 'preferences', decidedAt: new Date().toISOString(),
    }));
    if (rememberPreferences()) {
      localStorage.setItem('rx-theme', theme);
      localStorage.setItem('rx-language', language);
    } else {
      localStorage.removeItem('rx-theme');
      localStorage.removeItem('rx-language');
    }
    if (modal.contains(button)) closeModal();
    renderStorageNotice();
    $('footer .storage-link')?.focus({preventScroll: true});
  }
  if (button?.dataset.action === 'storage-details') {
    openModal(t('Cookies і кеш'), ui`<ul class="storage-details">
      <li><strong>Вхід.</strong> Cookie сесії діє до закриття браузера (до 12 годин на сервері) або до 30 днів, якщо ви обрали «Зберегти цей пристрій». Вихід завершує сесію.</li>
      <li><strong>Локальне сховище.</strong> Браузер зберігає профіль, резервну копію старих класів та ваш вибір щодо зберігання. Класи й учні зберігаються на сервері. Якщо ви обрали «Зберегти цей пристрій», браузер запам’ятовує емейл. Щоб прибрати емейл, увійдіть без цієї позначки. Дані можна видалити, очистивши дані сайту.</li>
      <li><strong>Мова й тема.</strong> Браузер запам’ятовує їх між відвідуваннями лише з вашого дозволу. Ви можете змінити вибір тут у будь-який час.</li>
      <li><strong>Кеш.</strong> Браузер може тимчасово зберігати файли інтерфейсу для швидшого завантаження. Відповіді API з даними кабінету не кешуються. Кеш можна очистити в налаштуваннях браузера.</li>
    </ul><div class="storage-actions">${storageChoiceActions()}</div>`);
  }
});

async function refreshTeacher(restore = false) {
  if (authBusy || route().startsWith('setup/') || document.activeElement?.closest?.('.student-search')) return;
  const revision = ++accessRevision;
  try {
    const access = await teacherApi('me');
    if (revision !== accessRevision || route().startsWith('setup/')) return;
    const changed = access.id !== teacher?.id || access.license.seats !== teacher?.license.seats;
    setTeacher(access);
    await loadServerClasses();
    if (restore && route() === 'login') navigateTo('dashboard');
    else if (changed) render();
  } catch (error) {
    if (revision !== accessRevision || route().startsWith('setup/')) return;
    const hadTeacher = Boolean(teacher);
    if (hadTeacher && error.status !== 401 && error.status !== 403) return;
    setTeacher(null);
    const message = error.status === 401
      ? (hadTeacher ? 'Сесію завершено. Увійдіть знову.' : route() !== 'login' ? 'Увійдіть, щоб відкрити дашборд.' : '')
      : error.status === 403 ? authErrors.inactive_license : serviceUnavailable;
    if (hadTeacher) {
      authMessage = message;
      history.replaceState(null, '', '#login');
      render();
    } else if (message) {
      setAuthMessage(message);
    }
  }
}

async function logout() {
  if (authBusy) return;
  ++accessRevision;
  setAuthBusy(true);
  try {
    await teacherApi('logout', 'POST');
    setTeacher(null);
    authMessage = '';
    navigateTo('login');
  } catch {
    toast(t(serviceUnavailable));
  } finally {
    setAuthBusy(false);
  }
}
function licenseExpiry() {
  const end = teacher.license.expires_on;
  if (!end) return t('Безстроково');
  const today = new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/Kyiv', year:'numeric', month:'2-digit', day:'2-digit'}).format(new Date());
  const days = Math.max(0, Math.round((Date.parse(end + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 86400000));
  return new Intl.DateTimeFormat(language, {dateStyle:'medium', timeZone:'UTC'}).format(new Date(end + 'T00:00:00Z')) + ' (' + days + ' ' + t('днів') + ')';
}
function renderDashboard() {
  const quota = teacher.license.seats;
  const stats = [
    [t('Квота місць'), quota, quota, '#34f882', licenseExpiry()],
    [t('Активних зараз'), 0, quota, '#1646fe', '', '—'],
    [t('Залишок'), 0, quota, '#10b878', '', '—'],
  ];
  const date = new Intl.DateTimeFormat(language, {dateStyle: 'full'}).format(new Date());
  return ui`<div class="heading"><div><div class="eyebrow">Огляд навчання</div><h1>${profile?ui`Вітаємо, ${esc(profile.first)}!`:t('Дашборд')}</h1><p>Усе, що відбувається у ваших класах, — під рукою.</p></div><span class="date">${esc(date)}</span></div><section class="stats" aria-label="Ліцензійні місця">${stats.map(([title,value,total,color,note,label])=>ui`<article class="stat">${ring(value,total,color,label)}<div><h3>${title}</h3>${note ? `<small>${esc(note)}</small>` : ''}</div></article>`).join('')}</section><p class="quota-note">Дані про зайняті й вільні місця з’являться після підключення гри.</p><div class="section-head"><h2>Ваші класи<span class="count">${classes.length}</span></h2><a href="#classes" class="text-link">Керувати класами</a></div><section class="classes">${classes.slice((page-1)*10,page*10).map(classCard).join('')||uiText('<div class="empty">Поки немає класів. Створіть перший у розділі «Керування класами».</div>')}</section>${pagination(classes.length)}`}
function classCard(c) {
 const open = expanded.has(c.id);
 const completed = c.students.reduce((total, student) => total + student.levels.filter(level => level.completed).length, 0);
 return ui`<article class="class-card ${open?'expanded':''}">
  <button class="class-summary" data-expand="${c.id}" aria-expanded="${open}" aria-controls="body-${c.id}">
   <span class="class-symbol">${esc(c.name.slice(0,3))}</span>
   <span><h3>${esc(c.name)}</h3><small>${c.students.length} учнів · ${c.seats} місць</small></span>
   <span class="status ${online(c)?'':'off'}">${online(c)} онлайн</span><span class="chevron">${icon('chevron')}</span>
  </button>
  ${open?ui`<div class="class-body" id="body-${c.id}">
   <div class="subject">${ring(completed, Math.max(1,c.students.length * 16), '#1646fe', completed)}
    <h4>Пройдені рівні</h4><small>${c.students.length} учнів</small></div>
   <div class="badge-area"><h3>Відкриті баджі</h3><p class="small">Баджі з’являться після перших досягнень.</p></div>
   <div class="class-foot"><span class="status ${online(c)?'':'off'}">Онлайн ${online(c)} з ${c.students.length} учнів</span>
    <a href="#class/${c.id}" class="text-link">Відкрити клас</a></div></div>`:''}
 </article>`;
}

function renderClasses(){return ui`<div class="heading"><div><div class="eyebrow">Ваш навчальний простір</div><h1>Керування класами</h1><p>Створюйте класи, діліться PIN-кодом і починайте навчання.</p></div><button class="primary" data-action="create">${icon('plus')}Створити клас</button></div><section class="table-panel"><div class="table-title row between"><h2>Усі класи<span class="count">${classes.length}</span></h2><small>По 10 на сторінці</small></div><div class="table-wrap class-table-wrap"><table><thead><tr><th>НАЗВА КЛАСУ</th><th>КІЛЬКІСТЬ МІСЦЬ</th><th>PIN-КОД</th><th><span class="visually-hidden">Дії</span></th></tr></thead><tbody>${classes.slice((page-1)*10,page*10).map(c=>ui`<tr><td><a class="row" href="#class/${c.id}"><span class="class-symbol">${esc(c.name.slice(0,3))}</span><span><strong>${esc(c.name)}</strong><br><small>${c.students.length} учнів приєднано</small></span></a></td><td>${c.seats}</td><td><button class="pin" data-copy="${c.pin}" aria-label="Копіювати PIN ${c.pin}">${c.pin}${icon('copy')}</button></td><td><details class="menu"><summary class="icon" aria-label="Дії з класом ${esc(c.name)}">${icon('more')}</summary><div class="dropdown" popover="manual"><button data-edit="${c.id}">Редагувати</button><button data-delete="${c.id}" style="color:var(--red)">Видалити</button></div></details></td></tr>`).join('')}</tbody></table>${classes.length?'':uiText('<div class="empty">Поки немає класів. Створіть свій перший клас.</div>')}</div>${pagination(classes.length)}</section>`}

function studentCount(count) {
  const category = new Intl.PluralRules(language).select(count);
  const words = {
    uk: {one:'учень', few:'учні', many:'учнів', other:'учня'},
    en: {one:'student', other:'students'},
    de: {one:'Schüler', other:'Schüler'},
    es: {one:'estudiante', other:'estudiantes'},
  };
  return count + ' ' + (words[language][category] || words[language].other);
}

Object.assign(paths, {
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/>',
  unlock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 7.5-2m-3.5 9v3"/>',
  reset: '<path d="M3 10a9 9 0 1 1 2 8M3 4v6h6"/>',
  back: '<path d="m10 5-7 7 7 7M3 12h18"/>',
});
function levelGrid(student) {
  return ui`<div class="levels embedded">${student.levels.map(level => {
    const action = level.is_open ? t('Закрити рівень') : t('Відкрити рівень');
    return ui`<span class="level-control"><button class="level ${level.is_open?'open':''} ${level.completed?'done':''}"
      data-level-toggle="${student.id}|${level.level}" aria-expanded="false"
      aria-label="${esc(student.name)}, ${level.level}: ${action}">${level.level}</button>
      <span class="level-popover"><button class="level-action" data-tooltip="${action}" aria-label="${action}"
        data-student-level="${student.id}|${level.level}|${level.is_open}">${icon(level.is_open?'lock':'unlock')}</button></span></span>`;
  }).join('')}</div>`;
}
function studentStatus(student) {
  const presence = student.presence;
  let code = 'offline';
  if (presence) code = presence.idle ? 'idle' : presence.location === 'menu' ? 'menu' : presence.activity || 'level';
  const statuses = {
    offline: ['Офлайн','Учень зараз не підключений до гри.'],
    idle: ['Бездіяльність','Понад дві хвилини не було дій, але гра підключена.'],
    code: ['Пише код','Учень працює над програмою в редакторі коду.'],
    circuit: ['Збирає схему','Учень з’єднує компоненти та працює зі схемою.'],
    moving: ['Рухається','Учень пересувається та досліджує рівень.'],
    menu: ['Головне меню','Гра запущена. Учень перебуває в головному меню.'],
    level: ['На рівні','Учень перебуває на рівні. Тип дії ще не визначено.'],
  };
  const [label, description] = statuses[code] || statuses.level;
  return `<span class="activity-status activity-${code}" tabindex="0" data-tooltip="${esc(t(description))}">${esc(t(label))}</span>`;
}
function badgePlaceholders() {
  return ui`<div class="achievement-placeholders">${['code','bolt','atom','star','trophy'].map(name =>
    `<span class="badge-placeholder" tabindex="0" data-tooltip="${esc(t('Бадж ще не отримано'))}" role="img" aria-label="${esc(t('Бадж ще не отримано'))}">${icon(name)}</span>`).join('')}</div>`;
}
function renderClass(c) {
  return ui`<div class="class-detail"><div class="heading"><div><div class="eyebrow">Простір класу</div><h1>${esc(c.name)}</h1>
    <p>${studentCount(c.students.length)} · ${c.seats} ${t('місць')}</p>
    <p class="class-capacity">${t('Можна додати ще')}: <strong>${Math.max(0,c.seats-c.students.length)}</strong></p></div>
    <button class="secondary" data-edit="${c.id}">${icon('edit')}Редагувати</button></div>
    <section class="class-toolbar"><div class="class-pin"><span class="small">PIN-код класу</span>
      <button class="pin" data-copy="${c.pin}" aria-label="${t('Копіювати PIN')} ${c.pin}">${c.pin}${icon('copy')}</button></div>
      <form class="bulk-levels" data-bulk-class="${c.id}">
        <label class="visually-hidden" for="bulk-level">Рівень для всіх учнів</label>
        <select id="bulk-level" name="level">${Array.from({length:16},(_,i)=>`<option value="${i+1}">${esc(t('Рівень'))} ${i+1}</option>`).join('')}</select>
        <button class="secondary" type="submit">Відкрити всім</button>
        <button class="icon reset-levels" type="button" data-reset-class="${c.id}" data-tooltip="${t('Закрити всі рівні')}" aria-label="Закрити всі рівні">${icon('reset')}</button>
      </form>
      <button class="primary" data-add-student="${c.id}">${icon('plus')}Додати учня</button></section>
    <section class="table-panel"><div class="table-title"><h2>Учні класу <span class="count">${c.students.length}</span></h2>
      <p class="small">Виберіть рівень, щоб змінити доступ.</p></div>
      <div class="students-scroll"><div class="students-inner">${c.students.map(student=>ui`
        <article class="student student-line">
          <div class="student-meta"><span class="student-avatar">${esc(student.first_name?.[0] || student.name[0])}${esc(student.last_name?.[0] || '')}</span>
            <div class="student-identity"><a href="#student/${student.id}"><strong>${esc(student.name)}</strong></a><small>${esc(student.public_id)}</small></div>
          </div>
          <div class="student-progress"><span class="small">Рівні</span>${levelGrid(student)}</div>
          <div class="student-line-actions">${studentStatus(student)}
            <button class="icon student-delete" data-remove-student="${student.id}" aria-label="Видалити учня" data-tooltip="${t('Видалити учня')}">${icon('close')}</button>
          </div>
        </article>`).join('') || uiText('<div class="empty">Учнів поки немає.</div>')}</div></div></section></div>`;
}
function durationText(seconds) {
  const total = Math.max(0,Math.floor(Number(seconds)||0));
  return [Math.floor(total/3600), Math.floor(total/60)%60, total%60].map(value=>String(value).padStart(2,'0')).join(':');
}
function renderStudent(student) {
  const opened = student.levels.filter(level=>level.is_open).length;
  const done = student.levels.filter(level=>level.completed).length;
  const location = student.presence?.location.startsWith('level:') ? t('Рівень')+' '+student.presence.location.split(':')[1] : t('Головне меню');
  return ui`<div class="student-detail">
    <a class="secondary student-back" href="#class/${student.class_id}">${icon('back')}До класу</a>
    <div class="heading"><div class="student-page-title"><span class="student-avatar">${esc(student.name.split(' ').map(name=>name[0]).slice(0,2).join(''))}</span>
      <div><h1>${esc(student.name)}</h1><p>${esc(student.public_id)}</p></div></div>
      <button class="secondary" data-edit-student="${student.id}">${icon('edit')}Редагувати</button></div>
    <section class="student-statistics">
      <article class="info-card"><span class="small">Відкрито рівнів</span><strong>${opened} / 16</strong></article>
      <article class="info-card"><span class="small">Пройдені рівні</span><strong>${done} / 16</strong></article>
      <article class="info-card"><span class="small">Час у грі</span><strong data-play-seconds="${student.played_seconds||0}" data-play-sampled="${Date.now()}" data-play-online="${Boolean(student.presence)}">${durationText(student.played_seconds)}</strong></article>
    </section>
    <section class="info-card student-state"><div><h2>Поточний статус</h2><p class="small">${student.presence?esc(location):t('Учень зараз не підключений до гри.')}</p></div>${studentStatus(student)}</section>
    <section class="info-card student-level-panel"><h2>Рівні</h2><p class="small">Виберіть рівень, щоб змінити доступ.</p>${levelGrid(student)}</section>
    <section class="info-card student-achievements"><h2>Відкриті баджі</h2>${badgePlaceholders()}</section>
  </div>`;
}
function editStudentModal(id) {
  const student = classes.flatMap(item=>item.students).find(item=>item.id===id);
  if (!student) return;
  openModal(t('Редагувати учня'),ui`<form>
    <label class="field">Ім’я<input name="first_name" value="${esc(student.first_name)}" maxlength="100" required></label>
    <label class="field">Прізвище або нік<input name="last_name" value="${esc(student.last_name)}" maxlength="100" required></label>
    <div class="error" role="alert"></div><div class="modal-actions"><button type="submit" class="primary">Зберегти зміни</button></div></form>`,
    async(data,form)=>{
      const button=form.querySelector('[type=submit]');
      if(button.disabled)return;
      button.disabled=true;
      try {
        await requestTeacherApi('students/'+id,'PUT',{first_name:data.get('first_name'),last_name:data.get('last_name')});
        if(form.isConnected)closeModal();
        await loadServerClasses();
      } catch(error) {form.querySelector('.error').textContent=t(error.message);}
      finally {button.disabled=false;}
    });
}
document.addEventListener('submit',async event=>{
  const form=event.target.closest('[data-bulk-class]');
  if(!form)return;
  event.preventDefault();
  const button=form.querySelector('[type=submit]');
  if(button.disabled)return;
  button.disabled=true;
  try {
    await requestTeacherApi('classes/'+form.dataset.bulkClass+'/levels','PUT',{level:Number(new FormData(form).get('level')),is_open:true});
    await loadServerClasses();
    toast(t('Рівень відкрито всім учням'));
  } catch(error) {toast(t(error.message));}
  finally {button.disabled=false;}
});
async function resetClassLevels(id) {
  try {
    await requestTeacherApi('classes/'+id+'/levels','PUT',{is_open:false});
    await loadServerClasses();
    toast(t('Доступ до всіх рівнів закрито'));
  } catch(error) {toast(t(error.message));}
}

let searchTimer;
let searchRevision = 0;

function studentSearchField() {
  return ui`<div class="student-search">
    <label class="visually-hidden" for="student-search">Ім’я, прізвище або ID</label>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg>
    <input id="student-search" type="search" placeholder="Ім’я, прізвище або ID" maxlength="200" autocomplete="off" aria-controls="student-search-results" aria-expanded="false">
    <div id="student-search-results" class="student-search-results" hidden></div>
  </div>`;
}
function closeStudentSearch() {
  const results = $('#student-search-results');
  if (results) results.hidden = true;
  $('#student-search')?.setAttribute('aria-expanded', 'false');
  clearTimeout(searchTimer);
  searchRevision++;
}
document.addEventListener('input', event => {
  if (event.target.id !== 'student-search') return;
  const input = event.target;
  const query = input.value.trim();
  closeStudentSearch();
  if (!query) return;
  const revision = searchRevision;
  searchTimer = setTimeout(async () => {
    const results = $('#student-search-results');
    if (!input.isConnected || revision !== searchRevision) return;
    try {
      const response = await requestTeacherApi('students?q=' + encodeURIComponent(query));
      if (!input.isConnected || revision !== searchRevision) return;
      results.innerHTML = response.items.map(student => `<a href="#class/${student.class_id}">
        <strong>${esc(student.first_name)} ${esc(student.last_name)}</strong>
        <small>${esc(student.public_id)} · ${esc(student.class_name)}</small></a>`).join('') ||
        '<p role="status">' + esc(t('Учнів не знайдено.')) + '</p>';
    } catch (error) {
      if (!input.isConnected || revision !== searchRevision) return;
      results.innerHTML = '<p role="status">' + esc(t(error.message)) + '</p>';
    }
    results.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  }, 250);
});
document.addEventListener('keydown', event => {
  const search = event.target.closest?.('.student-search');
  if (!search) return;
  if (event.key === 'Escape') { closeStudentSearch(); search.querySelector('input').focus(); }
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    const links = [...search.querySelectorAll('.student-search-results:not([hidden]) a')];
    if (!links.length) return;
    event.preventDefault();
    const current = links.indexOf(document.activeElement);
    const next = event.key === 'ArrowDown' ? (current + 1) % links.length : (current <= 0 ? links.length - 1 : current - 1);
    links[next].focus();
  }
});
document.addEventListener('click', event => {
  if (!event.target.closest('.student-search') || event.target.closest('.student-search-results a')) closeStudentSearch();
});

function parseStudentRows(text) {
  const rows = [];
  let fields = [], field = '', quoted = false, afterQuote = false;
  const delimiter = text.includes('\t') ? '\t' : ',';
  const finishField = () => { fields.push(field.trim()); field = ''; afterQuote = false; };
  const finishRow = () => {
    finishField();
    if (fields.some(Boolean)) {
      if (fields.length !== 2 || fields.some(value => !value || value.length > 100)) throw new Error(t('Кожен рядок має містити ім’я та прізвище.'));
      rows.push({first_name: fields[0], last_name: fields[1]});
    }
    fields = [];
  };
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (char === '"') { quoted = false; afterQuote = true; }
      else field += char;
    } else if (char === '"' && !field.trim() && !afterQuote) { field = ''; quoted = true; }
    else if (char === delimiter) finishField();
    else if (char === '\n' || char === '\r') { finishRow(); if (char === '\r' && text[i + 1] === '\n') i++; }
    else if (afterQuote && !/\s/u.test(char)) throw new Error(t('Перевірте лапки в CSV.'));
    else if (!afterQuote) field += char;
  }
  if (quoted) throw new Error(t('Перевірте лапки в CSV.'));
  finishRow();
  if (!rows.length || rows.length > 500) throw new Error(t('Додайте від 1 до 500 учнів.'));
  return rows;
}
function addStudentModal(classId) {
  const current = classes.find(item => item.id === classId);
  const available = Math.max(0, current.seats - current.students.length);
  openModal(t('Додати учня'), ui`<form data-student-form>
    <label class="field">Ім’я<input name="first" maxlength="100"></label>
    <label class="field">Прізвище або нік<input name="last" maxlength="100"></label>
    <details class="student-import"><summary>Імпорт списку</summary>
      <p class="small">Вставте по одному учню в рядок: ім’я та прізвище через кому або табуляцію.</p>
      <label class="field">CSV або таблиця<textarea name="rows" rows="5"></textarea></label>
      <label class="field">Файл CSV<input type="file" accept=".csv,.tsv,text/csv,text/tab-separated-values" data-student-file></label>
      <div data-import-preview class="small" aria-live="polite"></div>
    </details>
    <p class="small">${t('Доступно місць')}: ${available}</p>
    <div class="error" role="alert"></div><div class="modal-actions"><button type="submit" class="primary">Додати учня</button></div></form>`,
    async (data, form) => {
      const button = form.querySelector('[type=submit]');
      if (button.disabled) return;
      try {
        const text = String(data.get('rows') || '').trim();
        const students = text ? parseStudentRows(text) : [{first_name: String(data.get('first') || '').trim(), last_name: String(data.get('last') || '').trim()}];
        if (students.some(student => !student.first_name || !student.last_name)) throw new Error(t('Введіть ім’я та прізвище.'));
        if (students.length > available) throw new Error(t('У класі недостатньо вільних місць.'));
        button.disabled = true;
        await requestTeacherApi('classes/' + classId + '/students', 'POST', {students});
        if (modal.open && form.isConnected) closeModal();
        await loadServerClasses();
      } catch (error) {
        if (form.isConnected) form.querySelector('.error').textContent = t(error.message);
        else toast(t(error.message));
      } finally { button.disabled = false; }
    });
  const form = modal.querySelector('[data-student-form]');
  const preview = () => {
    const output = form.querySelector('[data-import-preview]');
    try {
      const students = parseStudentRows(form.elements.rows.value);
      output.textContent = students.map(student => student.first_name + ' ' + student.last_name).join(' · ');
    } catch (error) { output.textContent = form.elements.rows.value.trim() ? error.message : ''; }
  };
  form.elements.rows.addEventListener('input', preview);
  form.querySelector('[data-student-file]').addEventListener('change', async event => {
    const file = event.target.files[0];
    if (!file) return;
    if (file.size > 1024 * 1024) { form.querySelector('.error').textContent = t('Файл завеликий.'); return; }
    form.elements.rows.value = (await file.text()).replace(/^\uFEFF/u, '');
    preview();
  });
}

let returnFocus=null;
function openModal(title,body,onSubmit){returnFocus=document.activeElement;modal.innerHTML=ui`<div class="modal-top"><h2 id="modal-title">${title}</h2><button class="icon" data-action="close" aria-label="Закрити">${icon('close')}</button></div>${body}`;modal.showModal();const form=modal.querySelector('form');if(form&&onSubmit)form.onsubmit=e=>{e.preventDefault();onSubmit(new FormData(form),form)};modal.querySelector('input,select,button')?.focus()}
function closeModal(){modal.close();if(returnFocus?.isConnected)returnFocus.focus()}
modal.addEventListener('click',e=>{if(e.target===modal){const r=modal.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeModal()}});

function profileModal(first=false){const [firstName = '', ...lastName] = (teacher?.profile_name || '').trim().split(/\s+/u);
  const p = profile || {first: firstName, last: lastName.join(' '), role: 'Викладач'};
  openModal(first?t('Раді знайомству!'):t('Ваш профіль'),ui`<p>${first?t('Заповніть кілька деталей, щоб почати роботу з класами.'):t('Оновіть інформацію, яку бачите у своєму кабінеті.')}</p><form><label class="field">Ім’я<input name="first" value="${esc(p.first)}" placeholder="Введіть ім’я" maxlength="150" required></label><label class="field">Прізвище<input name="last" value="${esc(p.last)}" placeholder="Введіть прізвище" maxlength="150" required></label><label class="field">Посада<select name="role">${roles.map(r=>ui`<option value="${esc(r)}" ${r===p.role?'selected':''}>${esc(roleLabel(r))}</option>`).join('')}</select></label><p class="small">Ім’я та прізвище починатимуться з великої літери. Аватар з великих ініціалів з’явиться автоматично.</p><div class="error" role="alert"></div><div class="modal-actions">${first?'':uiText('<button type="button" class="secondary" data-action="close">Скасувати</button>')}<button type="submit" class="primary">${first?t('Почати роботу'):t('Зберегти зміни')}</button></div></form>`,(fd,form)=>{const first=normalizePersonName(fd.get('first')),last=normalizePersonName(fd.get('last'));if(!first||!last){form.querySelector('.error').textContent=t('Введіть ім’я та прізвище.');return}profile={...profile,first,last,role:fd.get('role')};saveProfile();closeModal();render();toast(t('Профіль збережено'))})}
const classUses = [['embedded', 'Embedded'], ['physics', 'Фізика'], ['mathematics', 'Математика'], ['other', 'Інше']];
const classAges = [['under_8', '<8'], ['8_9', '8–9'], ['10_11', '10–11'], ['12_13', '12–13'], ['14_15', '14–15'], ['16_plus', '16+']];

function classChoice(name, value, label, checked) {
  return `<label class="class-choice">
    <input type="checkbox" name="${name}" value="${value}" ${checked ? 'checked' : ''}>
    <span class="class-choice-pill"><span class="class-choice-mark" aria-hidden="true"></span>${esc(label)}</span>
  </label>`;
}

function classModal(id) {
  const c = classes.find(item => item.id === id);
  const classId = c?.id ?? crypto.randomUUID();
  const settings = c?.settings;
  const minSeats = Math.max(1, c?.students.length || 0);
  const availableSeats = teacher.license.seats - classes.reduce((sum, item) => sum + item.seats, 0) + (c?.seats || 0);
  const maxSeats = Math.max(c?.seats || 0, availableSeats, 0);
  if (!c && availableSeats <= 0) {
    toast(t('Усі місця ліцензії вже розподілені між класами.'));
    return;
  }
  const selectedAges = new Set(settings?.age_categories);
  const selectedUses = new Set(settings?.usage);
  openModal(c ? t('Редагувати клас') : t('Створити клас'), ui`
    <p>${c ? t('Оновіть назву та кількість місць у класі.') : t('Дайте класу назву — PIN-код для учнів створиться автоматично.')}</p>
    <form data-class-form>
      <label class="field">Назва класу<input name="name" value="${esc(c?.name || '')}" placeholder="Наприклад, 7-А · Робототехніка" maxlength="32" required><small>Не більше 32 символів</small></label>
      <label class="field">Кількість учнів<input name="seats" type="number" value="${c?.seats || Math.max(1, Math.min(20, maxSeats))}" min="${minSeats}" max="${maxSeats}" step="1" required><small>Від ${minSeats} до ${maxSeats} місць</small></label>
      <fieldset class="class-choice-group">
        <legend>Використання для</legend>
        <div class="class-choices">${classUses.map(([code, label]) => classChoice('usage', code, t(label), selectedUses.has(code))).join('')}</div>
        <div data-custom-usage ${selectedUses.has('other') ? '' : 'hidden'}>
          <label class="field">Вкажіть своє використання<input name="custom_usage" value="${esc(settings?.custom_usage || '')}" maxlength="120" ${selectedUses.has('other') ? 'required' : 'disabled'}></label>
        </div>
      </fieldset>
      <fieldset class="class-choice-group">
        <legend>Вікова категорія</legend>
        <div class="class-choices">
          ${classAges.map(([code, label]) => classChoice('age_categories', code, label, selectedAges.has(code))).join('')}
          ${classChoice('all_ages', 'all', t('Всі'), selectedAges.size === classAges.length)}
        </div>
      </fieldset>
      <div class="error" role="alert"></div>
      <div class="modal-actions"><button type="button" class="secondary" data-action="close">Скасувати</button><button type="submit" class="primary">${c ? t('Зберегти зміни') : t('Створити клас')}</button></div>
    </form>`, async (fd, form) => {
    const error = form.querySelector('.error');
    const submit = form.querySelector('[type=submit]');
    if (submit.disabled) return;
    const name = fd.get('name').trim(), seats = Number(fd.get('seats'));
    if (!name || name.length > 32 || !Number.isInteger(seats) || seats < minSeats || seats > maxSeats) {
      error.textContent = t('Перевірте назву та кількість місць.');
      return;
    }
    const usage = fd.getAll('usage');
    const custom_usage = usage.includes('other') ? fd.get('custom_usage')?.trim() : null;
    if (usage.includes('other') && !custom_usage) {
      error.textContent = t('Вкажіть своє використання');
      return;
    }
    submit.disabled = true;
    error.textContent = '';
    const owner = teacher?.id;
    try {
      const settings = {usage, custom_usage, age_categories: fd.getAll('age_categories')};
      const savedClass = await requestTeacherApi(c ? 'classes/' + c.id : 'classes', c ? 'PUT' : 'POST', {name, seats, settings});
      const saved = {...settings, class_id: savedClass.id};
      if (teacher?.id !== owner) return;
      if (c) Object.assign(c, savedClass, {settings: saved});
      else { classes.unshift({...savedClass, completed: 0, students: [], settings: saved}); page = 1; }
      if (modal.open && form.isConnected) closeModal();
      render();
      toast(c ? t('Клас оновлено') : t('Клас створено'));
    } catch (failure) {
      error.textContent = t(failure.message || serviceUnavailable);
      if (failure.message === 'Недостатньо вільних місць у ліцензії.') {
        toast(t(failure.message));
      }
    } finally {
      submit.disabled = false;
    }
  });
}

document.addEventListener('change', event => {
  const choice = event.target;
  const form = choice.closest('[data-class-form]');
  if (!form) return;
  if (choice.name === 'usage' && choice.value === 'other') {
    const input = form.elements.custom_usage;
    form.querySelector('[data-custom-usage]').hidden = !choice.checked;
    input.required = choice.checked;
    input.disabled = !choice.checked;
    if (choice.checked) input.focus();
  }
  if (choice.name === 'all_ages' || choice.name === 'age_categories') {
    const ages = Array.from(form.querySelectorAll('[name=age_categories]'));
    const all = form.elements.all_ages;
    if (choice === all) ages.forEach(age => { age.checked = all.checked; });
    all.checked = ages.every(age => age.checked);
  }
});
function confirmModal(title,text,label,action,danger=false){openModal(title,ui`<p>${text}</p><div class="modal-actions"><button class="secondary" data-action="close">Скасувати</button><button class="${danger?'danger':'primary'}" id="confirm-action">${label}</button></div>`);$('#confirm-action').onclick=()=>{action();closeModal();render()}}

function recover() {
  const email = $('#login-form [name=email]')?.value || '';
  openModal(t('Відновити пароль'), ui`
    <p>Введіть електронну пошту, на яку оформлено ліцензію.</p>
    <form>
      <label class="field">Емейл<input name="email" type="email" value="${esc(email)}" maxlength="254" autocomplete="email" required></label>
      <div class="error" role="alert"></div>
      <div class="modal-actions"><button type="button" class="secondary" data-action="close">Скасувати</button>
      <button type="submit" class="primary">Далі</button></div>
    </form>`, async (fields, form) => {
    const button = form.querySelector('[type=submit]');
    const error = form.querySelector('.error');
    if (button.disabled) return;
    button.disabled = true;
    error.textContent = '';
    try {
      await teacherApi('recover', 'POST', {email: fields.get('email').trim()});
      if (!modal.open || !form.isConnected) return;
      const opener = returnFocus;
      modal.close();
      openModal(t('Запит прийнято'), ui`
        <p>Якщо на цю адресу оформлено активну ліцензію, запит буде доступний адміністратору. Посилання для відновлення надає адміністратор.</p>
        <div class="modal-actions"><button type="button" class="primary" data-action="close">Зрозуміло</button></div>`);
      returnFocus = opener;
    } catch (failure) {
      error.textContent = t(failure.status === 422 ? 'Введіть коректну електронну пошту.' : serviceUnavailable);
    } finally {
      button.disabled = false;
    }
  });
}
async function copyPin(pin){try{await navigator.clipboard.writeText(pin);toast(t('PIN-код скопійовано'))}catch{openModal(t('PIN-код класу'),ui`<p>Автоматичне копіювання недоступне. Скопіюйте код із поля.</p><input value="${pin}" readonly aria-label="PIN-код для копіювання"><div class="modal-actions"><button class="primary" data-action="close">Готово</button></div>`);modal.querySelector('input').select()}}
function avatar(){openModal(t('Змінити аватар'),ui`<p>Додайте своє зображення або залиште аватар з ініціалів.</p><label class="field">Зображення (PNG, JPEG, WebP, до 2 МБ)<input id="avatar-file" type="file" accept="image/png,image/jpeg,image/webp"></label><div id="avatar-error" class="error" role="alert"></div><div class="modal-actions"><button class="secondary" id="avatar-reset">Використати ініціали</button><button class="primary" data-action="close">Готово</button></div>`);$('#avatar-reset').onclick=()=>{delete profile.avatar;saveProfile();closeModal();render()};$('#avatar-file').onchange=e=>{const f=e.target.files[0];if(!f)return;if(!['image/png','image/jpeg','image/webp'].includes(f.type)||f.size>2*1024*1024){$('#avatar-error').textContent=t('Оберіть PNG, JPEG або WebP до 2 МБ.');return}const reader=new FileReader();reader.onload=()=>{const img=new Image();img.onload=()=>{const canvas=document.createElement('canvas');canvas.width=canvas.height=200;const ctx=canvas.getContext('2d');const side=Math.min(img.width,img.height);ctx.drawImage(img,(img.width-side)/2,(img.height-side)/2,side,side,0,0,200,200);profile.avatar=canvas.toDataURL('image/jpeg',.85);saveProfile();closeModal();render();toast(t('Аватар оновлено'))};img.src=reader.result};reader.readAsDataURL(f)}}
function setMobileSidebar(open) {
  mobile = open;
  $('.shell')?.classList.toggle('mobile-open', open);
  $('.mobile-menu')?.setAttribute('aria-expanded', String(open));
}

async function deleteClass(c) {
  try {
    await requestTeacherApi('classes/' + c.id, 'DELETE');
    classes = classes.filter(item => item.id !== c.id);
    render();
    toast(t('Клас видалено'));
  } catch (failure) { toast(t(failure.message || serviceUnavailable)); }
}

function positionLevelMenu(control) {
  const menu = control.querySelector('.level-popover');
  const rect = control.getBoundingClientRect();
  const width = menu.getBoundingClientRect().width;
  menu.style.left = Math.max(8 - rect.left, Math.min(0, window.innerWidth - rect.left - width - 8)) + 'px';
  menu.style.right = 'auto';
  menu.style.transform = 'none';
}
for (const eventName of ['pointerover', 'focusin']) {
  document.addEventListener(eventName, event => {
    const control = event.target.closest?.('.level-control');
    if (control) positionLevelMenu(control);
    const hint = event.target.closest?.('[data-tooltip]');
    if (hint) {
      const rect = hint.getBoundingClientRect();
      const width = parseFloat(getComputedStyle(hint,'::after').width) || 160;
      hint.style.setProperty('--hint-left', Math.max(8-rect.left, Math.min(0, window.innerWidth-rect.left-width-8)) + 'px');
    }
  });
}
async function updateStudentLevel(button) {
  if (button.disabled) return;
  const [id, level, open] = button.dataset.studentLevel.split('|');
  button.disabled = true;
  try {
    await requestTeacherApi('students/' + id + '/levels/' + level, 'PUT', {is_open: open !== 'true'});
    await loadServerClasses();
  } catch (error) {
    toast(t(error.message));
    button.disabled = false;
  }
}
document.addEventListener('click', event => {
  document.querySelectorAll('.level-control.is-open').forEach(control => {
    if (control.contains(event.target)) return;
    control.classList.remove('is-open');
    control.querySelector('.level').setAttribute('aria-expanded', 'false');
  });
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  const control = event.target.closest?.('.level-control');
  if (!control) return;
  control.classList.remove('is-open');
  control.querySelector('.level').setAttribute('aria-expanded', 'false');
  event.target.blur();
});
document.addEventListener('click',e=>{const b=e.target.closest('button,a');if(!b)return;if(b.dataset.editStudent){editStudentModal(b.dataset.editStudent);return}if(b.dataset.resetClass){confirmModal(t('Закрити всі рівні?'),t('Усім учням класу буде закрито доступ до всіх рівнів. Прогрес проходження збережеться.'),t('Закрити всі рівні'),()=>resetClassLevels(b.dataset.resetClass),true);return}if(b.dataset.addStudent){addStudentModal(b.dataset.addStudent);return}if(b.dataset.removeStudent){confirmModal(t('Видалити учня?'),t('Доступ учня до класу буде закрито.'),t('Видалити'),async()=>{try{await requestTeacherApi('students/'+b.dataset.removeStudent,'DELETE');await loadServerClasses()}catch(error){toast(t(error.message))}},true);return}if(b.dataset.levelToggle){const control=b.closest('.level-control');const open=control.classList.toggle('is-open');b.setAttribute('aria-expanded',String(open));positionLevelMenu(control);return}if(b.dataset.studentLevel){updateStudentLevel(b);return}if(b.dataset.action==='theme'){theme=theme==='light'?'dark':'light';if(rememberPreferences())localStorage.setItem('rx-theme',theme);render();return}if(b.dataset.action==='close'){closeModal();return}if(b.dataset.action==='recover')recover();if(b.dataset.action==='create')classModal();if(b.dataset.action==='profile')profileModal();if(b.dataset.action==='avatar')avatar();if(b.dataset.action==='collapse'){collapsed=!collapsed;render()}if(b.dataset.action==='mobile'){setMobileSidebar(!mobile);return}if(b.dataset.action==='dismiss-sidebar'){setMobileSidebar(false);$('.mobile-menu')?.focus({preventScroll:true});return}if(b.dataset.action==='logout')confirmModal(t('Вийти з кабінету?'),t('Ви зможете повернутися до роботи після входу.'),t('Вийти'),logout);if(b.dataset.action==='notifications' && typeof openNotifications==='function')openNotifications();if(b.dataset.expand){expanded.has(b.dataset.expand)?expanded.delete(b.dataset.expand):expanded.add(b.dataset.expand);render()}if(b.dataset.page){page=Number(b.dataset.page);render();window.scrollTo({top:0,behavior:'smooth'})}if(b.dataset.copy)copyPin(b.dataset.copy);if(b.dataset.edit)classModal(b.dataset.edit);if(b.dataset.delete){const c=classes.find(c=>c.id===b.dataset.delete);confirmModal(t('Видалити клас?'),ui`Клас «${esc(c.name)}» і його учнів буде видалено.`, t('Видалити клас'),()=>deleteClass(c),true)}if(b.dataset.next){const c=classes.find(c=>c.id===b.dataset.next),n=c.completed+1;confirmModal(ui`Відкрити урок №${n}?`,ui`Відкрити всім учням класу «${esc(c.name)}» урок №${n}? Проходження учням буде зараховано після завершення в грі.`, t('Відкрити урок'),()=>{c.students.forEach(s=>s.access.forEach(a=>a[n-1]=true));save();toast(ui`Урок №${n} відкрито всім учням`)})}if(b.dataset.level){const [cid,sid,si,li]=b.dataset.level.split('|'),c=classes.find(c=>c.id===cid),s=c.students.find(s=>s.id===sid),open=s.access[si][li];confirmModal(ui`${open?t('Закрити рівень'):t('Відкрити рівень')} ${Number(li)+1}?`,ui`${t(subjects[si])} · ${esc(s.name)}. ${open?t('Учень втратить доступ до цього рівня. Збережений результат залишиться.'):t('Учень отримає доступ до цього рівня.')}`,open?t('Закрити рівень'):t('Відкрити рівень'),()=>{s.access[si][li]=!open;save();toast(open?t('Рівень закрито'):t('Рівень відкрито'))})}if(mobile&&b.tagName==='A'&&b.getAttribute('href')?.startsWith('#'))setMobileSidebar(false)});

window.addEventListener('hashchange', () => {
  authMessage = '';
  if (modal.open) modal.close();
  render();
  if (teacher && !authBusy) refreshTeacher();
  window.scrollTo(0, 0);
});
window.addEventListener('focus', () => { if (teacher) refreshTeacher(); });
if (typeof fetch === 'function') {
  window.setInterval(() => { if (teacher && !document.hidden) refreshTeacher(); }, 30000);
  window.setInterval(() => {
    document.querySelectorAll('[data-play-seconds]').forEach(element=>{
      const elapsed=element.dataset.playOnline==='true' ? (Date.now()-Number(element.dataset.playSampled))/1000 : 0;
      element.textContent=durationText(Number(element.dataset.playSeconds)+Math.min(90,elapsed));
    });
  },1000);
  refreshTeacher(true);
}
document.addEventListener('toggle', event => {
  const menu = event.target;
  if (!menu.matches?.('.class-table-wrap .menu')) return;
  const dropdown = menu.querySelector('.dropdown');
  if (!menu.open) { if (dropdown.matches(':popover-open')) dropdown.hidePopover(); return; }
  dropdown.showPopover();
  const button = menu.querySelector('summary').getBoundingClientRect();
  dropdown.style.left = Math.max(8, Math.min(window.innerWidth - dropdown.offsetWidth - 8, button.right - dropdown.offsetWidth)) + 'px';
  dropdown.style.top = Math.max(8, Math.min(window.innerHeight - dropdown.offsetHeight - 8, button.bottom + 5)) + 'px';
}, true);

document.addEventListener('click', e => document.querySelectorAll('details[open]').forEach(d => {
  if (!d.contains(e.target)) d.open = false;
}));
render();
document.addEventListener('click', event => {
  const option = event.target.closest('button[data-language]');
  const nextLanguage = option?.dataset.language;
  if (!isSupportedLanguage(nextLanguage)) return;
  if (nextLanguage === language) {
    const control = option.closest('.language-control');
    control.open = false;
    control.querySelector('summary').focus();
    return;
  }
  const form = $('#login-form');
  const draft = form ? {
    email: form.elements.email.value,
    password: form.elements.password.value,
    remember: form.elements.remember.checked,
  } : null;
  language = nextLanguage;
  if (rememberPreferences()) localStorage.setItem('rx-language', language);
  render();
  if (draft && $('#login-form')) {
    const next = $('#login-form');
    next.elements.email.value = draft.email;
    next.elements.password.value = draft.password;
    next.elements.remember.checked = draft.remember;
  }
  $('.language-trigger')?.focus();
});

document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || modal.open) return;
  const control = $('.language-control[open]');
  if (!control) return;
  control.open = false;
  if (control.contains(document.activeElement)) control.querySelector('summary').focus();
});
