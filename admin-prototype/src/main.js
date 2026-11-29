import {adminApi} from './admin-api.js';
import {AsYouType, parsePhoneNumberFromString} from './phone-format.js';

const iconPaths={list:'<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 8h8M8 12h8M8 16h5"/>',dashboard:'<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',logout:'<path d="M9 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4M10 12h11m-4-4 4 4-4 4"/>',bell:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',back:'<path d="m10 5-7 7 7 7M3 12h18"/>',menu:'<path d="M4 6h16M4 12h16M4 18h16"/>',collapse:'<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M9 3v18m7-14-4 5 4 5"/>',more:'<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>',calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4M17 3v4M3 11h18m-13 5h2m3 0h2"/>',users:'<path d="M3 21v-2a5 5 0 0 1 5-5h3a5 5 0 0 1 5 5v2M18 14a4 4 0 0 1 3 4v3"/><circle cx="9" cy="6" r="4"/><path d="M17 2a4 4 0 0 1 0 8"/>',check:'<path d="m5 12 4 4L19 6"/>',close:'<path d="m6 6 12 12M6 18 18 6"/>',edit:'<path d="m14 5 5 5M4 20l4-1L20 7a2.8 2.8 0 0 0-4-4L4 15z"/>',trash:'<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/>',shield:'<path d="M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6z"/><path d="m8 12 3 3 5-6"/>',plus:'<path d="M12 5v14M5 12h14"/>',chevron:'<path d="m9 5 7 7-7 7"/>',chevronDown:'<path d="m6 9 6 6 6-6"/>',clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'};
const icon=k=>`<svg viewBox="0 0 24 24" aria-hidden="true">${iconPaths[k]||iconPaths.list}</svg>`;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const countryFlag = code => /^[A-Z]{2}$/.test(code || '')
  ? String.fromCodePoint(...Array.from(code, letter => 127397 + letter.charCodeAt(0))) : '';

let licenses = [], countries = [], selectedCard = null, activity = [], messages = [], summary = null, today, admin = null, pageRequest = 0, loginDestination = 'licenses';
let collapsed = false, expanded = false, drawer = false, toastTimer, calendarMonth, lastFocus = null;
let activePage = 1, activePerPage = 5, archivePage = 1, archivePerPage = 5;
let createRequest = null;
let savedLogin = '';
try { savedLogin = localStorage.getItem('rx_saved_login') || ''; } catch {}
const durationPresets=[['10d','10 днів'],['1m','1 міс.'],['3m','3 міс.'],['6m','6 міс.'],['1y','1 рік'],['2y','2 роки'],['3y','3 роки'],['perpetual','Безстроково']];
const isPerpetual=v=>['безстроково','perpetual'].includes(String(v??'').trim().toLowerCase());
const isArchived = l => l.status !== 'active';
const dateFormat=s=>isPerpetual(s)?'Безстроково':(s?s.split('-').reverse().join('.'):'');
const pluralDays=n=>{const a=Math.abs(n)%100,m=a%10;return a>10&&a<20?'днів':m===1?'день':m>=2&&m<=4?'дні':'днів'};
const diffDays=(a,b)=>{const [y1,m1,d1]=a.split('-').map(Number),[y2,m2,d2]=b.split('-').map(Number);return Math.round((Date.UTC(y2,m2-1,d2)-Date.UTC(y1,m1-1,d1))/86400000)};
const addDays=(iso,days)=>{const [y,m,d]=iso.split('-').map(Number);return new Date(Date.UTC(y,m-1,d+days)).toISOString().slice(0,10)};
const addMonths=(iso,months)=>{const [y,m,d]=iso.split('-').map(Number);const t=m-1+months,ty=y+Math.floor(t/12),nm=((t%12)+12)%12,max=new Date(Date.UTC(ty,nm+1,0)).getUTCDate();return new Date(Date.UTC(ty,nm,Math.min(d,max))).toISOString().slice(0,10)};
const addDuration=(iso,preset)=>({'10d':addDays(iso,10),'1m':addMonths(iso,1),'3m':addMonths(iso,3),'6m':addMonths(iso,6),'1y':addMonths(iso,12),'2y':addMonths(iso,24),'3y':addMonths(iso,36),'perpetual':'perpetual'}[preset]||null);
const nextDayFormat=iso=>dateFormat(addDays(iso,1));
const shortEmail=s=>{const [name,domain]=s.split('@');return name.slice(0,3)+'...@'+domain};
const active=()=>licenses.filter(l=>!isArchived(l));
const archived=()=>licenses.filter(isArchived);

const soon = () => active().filter(l => !isPerpetual(l.date) && l.date <= addDays(today, 7));
const brand=()=>`<a class="brand" href="#licenses" aria-label="RobocodeXR Admin — список ліцензій"><span class="brandmark">XR</span><span class="brandname">RobocodeXR<span class="brandtag">ADMIN</span></span></a>`;
const btn=(label,action,kind='primary',ico='')=>`<button type="button" class="button ${kind}" ${action}>${ico?icon(ico):''}${label}</button>`;
function paginate(items,page,perPage){const pages=Math.max(1,Math.ceil(items.length/perPage));const current=Math.min(Math.max(1,page),pages);const start=(current-1)*perPage;return {slice:items.slice(start,start+perPage),current,pages,start:items.length?start+1:0,end:Math.min(start+perPage,items.length),total:items.length};}

function route() {
  const [page = 'licenses', rawId] = (location.hash.slice(1) || 'licenses').split('/');
  return {
    page: page === 'signedout' ? 'login' :
      ['licenses', 'dashboard', 'create', 'edit', 'license', 'login'].includes(page) ? page : 'licenses',
    id: rawId || '',
  };
}

function navigate(path) {
  if (location.hash === '#' + path) loadPage();
  else location.hash = path;
}

function clearSession() {
  admin = null;
  licenses = [];
  summary = null;
  closeFloating();
  closeModal();
  document.querySelector('.toast')?.remove();
  history.replaceState(null, '', '#login');
  render();
}

async function loadPage() {
  const request = ++pageRequest;
  const {page, id} = route();
  if (page !== 'login') loginDestination = ['edit', 'license'].includes(page) ? page + '/' + id : page;
  if (page === 'login' && admin === null) {
    render();
    return;
  }
  closeFloating();
  closeModal();
  try {
    const [records, dashboard, countryData] = await Promise.all([
      adminApi('/licenses'), adminApi('/dashboard'), adminApi('/countries'),
    ]);
    countries = countryData.map(country => ({...country, name: new Intl.DisplayNames(['en'], {type: 'region'}).of(country.code) || country.name})).sort((a,b) => a.name.localeCompare(b.name,'en')); selectedCard = null; activity = []; messages = [];
    if (['license', 'edit'].includes(page)) {
      try {
        selectedCard = await adminApi('/license-cards/' + encodeURIComponent(id));
        if (page === 'license') {
          [activity, messages] = await Promise.all([
            adminApi('/license-cards/' + encodeURIComponent(id) + '/activity'),
            adminApi('/license-cards/' + encodeURIComponent(id) + '/messages'),
          ]);
        }
      } catch (error) {
        if (![404, 422].includes(error.status)) throw error;
      }
    }
    if (request !== pageRequest) return;
    licenses = records.map(record => ({
      id: record.id, uuid: record.uuid,
      school: record.company,
      email: record.teacher_email,
      seats: record.seats,
      date: record.expires_on ?? 'perpetual',
      status: record.status,
      archivedAt: record.archived_at,
    }));
    summary = dashboard;
    today = summary.today;
    render();
  } catch (error) {
    if (request !== pageRequest) return;
    if (error.status === 401) {
      clearSession();
      return;
    }
    document.querySelector('#app').innerHTML = `<main class="login-screen"><section class="surface load-state">
      <h1>Не вдалося завантажити кабінет</h1>
      <p role="alert">${esc(error.message)}</p>
      ${btn('Спробувати ще раз', 'data-action="retry"')}
    </section></main>`;
  }
}

async function start() {
  try {
    admin = await adminApi('/auth/me');
    if (route().page === 'login') history.replaceState(null, '', '#licenses');
  } catch (error) {
    if (error.status === 401 && route().page === 'login') {
      clearSession();
      return;
    }
  }
  await loadPage();
}
function setDurationDisplay(value,label){const btnEl=document.querySelector('#duration'),lblEl=document.querySelector('#duration-label'),valEl=document.querySelector('#duration-value');if(!btnEl||!lblEl||!valEl)return;valEl.value=value||'';lblEl.textContent=label||'Оберіть тривалість';btnEl.classList.toggle('is-placeholder',!value);}
function syncFromDate(){const dateEl=document.querySelector('#date'),dateHelp=document.querySelector('#date-help-text'),durHelp=document.querySelector('#duration-help-text');if(!dateEl)return;const raw=dateEl.value.trim();if(isPerpetual(raw)){setDurationDisplay('perpetual','Безстроково');if(durHelp)durHelp.textContent='Без обмеження терміну дії.';if(dateHelp)dateHelp.textContent='Безстрокова ліцензія без дати завершення.';return;}const iso=parseDate(raw);if(iso&&iso>=today){const days=diffDays(today,iso);setDurationDisplay(days===10?'10d':'custom',`${days} ${pluralDays(days)}`);if(durHelp)durHelp.textContent=`${days} ${pluralDays(days)} від ${dateFormat(today)}.`;if(dateHelp)dateHelp.textContent=`Завершується о 00:00 ${nextDayFormat(iso)}.`;}else{setDurationDisplay('','Оберіть тривалість');if(durHelp)durHelp.textContent='Або оберіть конкретну дату в календарі.';if(dateHelp)dateHelp.textContent='Діє включно; завершується о 00:00 наступного дня.';}}
function syncFromDuration(val){const dateEl=document.querySelector('#date'),dateHelp=document.querySelector('#date-help-text'),durHelp=document.querySelector('#duration-help-text');if(!dateEl||!val)return;const found=durationPresets.find(([k])=>k===val);if(val==='perpetual'){setDurationDisplay('perpetual',found?found[1]:'Безстроково');dateEl.value='Безстроково';if(durHelp)durHelp.textContent='Без обмеження терміну дії.';if(dateHelp)dateHelp.textContent='Безстрокова ліцензія без дати завершення.';validateField('date');return;}const iso=addDuration(today,val);if(iso){setDurationDisplay(val,found?found[1]:'');dateEl.value=dateFormat(iso);const days=diffDays(today,iso);if(durHelp)durHelp.textContent=`${days} ${pluralDays(days)} від ${dateFormat(today)}.`;if(dateHelp)dateHelp.textContent=`Завершується о 00:00 ${nextDayFormat(iso)}.`;validateField('date');}}
function showDurationMenu(){const slot=document.querySelector('#duration-slot'),valEl=document.querySelector('#duration-value');if(!slot)return;const current=valEl?.value||'';slot.innerHTML=`<div class="popup duration-menu" role="listbox" aria-label="Тривалість ліцензії в днях">${durationPresets.map(([v,label])=>{const target=v==='perpetual'?'∞':dateFormat(addDuration(today,v));return `<button type="button" role="option" aria-selected="${current===v}" class="${current===v?'selected':''}" data-action="pick-duration" data-value="${v}"><span>${label}</span><span class="duration-hint">${target}</span></button>`;}).join('')}</div>`;document.querySelector('[data-action=duration-toggle]')?.setAttribute('aria-expanded','true');}
function loginView(){return `<main class="login-screen"><header class="login-top-brand"><span class="brandmark">XR</span><span class="login-brand-title">RobocodeXR Administrator Panel</span></header><section class="login-card" aria-labelledby="login-title"><p class="login-eyebrow">ПАНЕЛЬ АДМІНІСТРАТОРА</p><h1 id="login-title">Вхід до панелі</h1><p class="login-subtitle">Увійдіть, щоб керувати ліцензіями<br>та доступом до навчання.</p><form id="login-form" novalidate><p id="login-error" class="field-error" role="alert"></p><div class="login-field"><label for="login-user">Логін</label><input id="login-user" name="login" type="text" placeholder="Введіть логін" autocomplete="username" maxlength="100" value="${esc(savedLogin)}" aria-describedby="login-user-error" aria-invalid="false"><p class="field-error" id="login-user-error" aria-live="polite"></p></div><div class="login-field"><label for="login-pass">Пароль</label><input id="login-pass" name="password" type="password" placeholder="Введіть пароль" autocomplete="current-password" maxlength="1024" aria-describedby="login-pass-error" aria-invalid="false"><p class="field-error" id="login-pass-error" aria-live="polite"></p></div><label class="login-remember"><input type="checkbox" id="login-remember" name="remember" ${savedLogin?'checked':''}><span>Запам’ятати мене на цьому пристрої</span></label><button type="submit" class="button primary login-submit"><span>Увійти</span>${icon('chevron')}</button></form></section><footer class="login-footer">${icon('shield')}<span>Robocode XR 2026</span></footer></main>`}

async function submitLogin(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const login = form.elements.login;
  const password = form.elements.password;
  const errorMessage = form.querySelector('#login-error');
  errorMessage.textContent = '';
  document.querySelector('.toast')?.remove();
  clearTimeout(toastTimer);
  for (const [field, value, message] of [
    [login, login.value.trim(), 'Введіть логін.'],
    [password, password.value, 'Введіть пароль.'],
  ]) {
    if (value) continue;
    field.setAttribute('aria-invalid', 'true');
    form.querySelector('#' + field.id + '-error').textContent = message;
    field.focus();
    return;
  }
  const button = form.querySelector('button[type=submit]');
  if (button.disabled) return;
  button.disabled = true;
  const remember = form.elements.remember.checked;
  try {
    admin = await adminApi('/auth/login', {
      method: 'POST',
      body: {login: login.value.trim(), password: password.value, remember},
    });
    savedLogin = remember ? admin.login : '';
    try {
      if (remember) localStorage.setItem('rx_saved_login', savedLogin);
      else localStorage.removeItem('rx_saved_login');
    } catch {}
    password.value = '';
    navigate(loginDestination);
  } catch (error) {
    const message = error.status === 401 ? 'Неправильний логін або пароль. Перевірте дані та спробуйте ще раз.' : error.message;
    errorMessage.textContent = message;
    toast(message, true);
  } finally {
    button.disabled = false;
  }
}
function render(){closeFloating();drawer=false;const {page,id}=route();if(page==='login'){document.querySelector('#app').innerHTML=loginView();const lf=document.querySelector('#login-form');lf?.addEventListener('submit',submitLogin);lf?.addEventListener('input',e=>{lf.querySelector('#login-error').textContent='';if(e.target.id==='login-user'){document.querySelector('#login-user-error').textContent='';e.target.setAttribute('aria-invalid','false');}if(e.target.id==='login-pass'){document.querySelector('#login-pass-error').textContent='';e.target.setAttribute('aria-invalid','false');}});window.scrollTo(0,0);return;}
if (!summary) return;
const form=page==='create'||page==='edit';const current=form?(page==='edit'?'Редагування':'Нова ліцензія'):page==='license'?'Картка ліцензії':page==='dashboard'?'Дашборд':'Список ліцензій';
document.querySelector('#app').innerHTML=`<div class="app ${collapsed?'collapsed':''} ${expanded?'expanded':''}" id="shell"><div class="drawer-shade" data-action="drawer-close"></div><aside class="sidebar" aria-label="Основна навігація">${brand()}<button class="collapse-toggle" data-action="collapse" aria-label="Згорнути або розгорнути меню" aria-expanded="${!collapsed}">${icon('collapse')}<span class="toggle-label">Згорнути меню</span></button><nav class="nav"><a href="#licenses" class="navitem ${page!=='dashboard'?'active':''}" ${page!=='dashboard'?'aria-current="page"':''} title="Список ліцензій">${icon('list')}<span class="nav-label">Список ліцензій</span></a><a href="#dashboard" class="navitem ${page==='dashboard'?'active':''}" ${page==='dashboard'?'aria-current="page"':''} title="Дашборд">${icon('dashboard')}<span class="nav-label">Дашборд</span></a></nav><div class="sidebar-footer"><div class="admin-profile"><span class="avatar" aria-hidden="true">${esc(admin?.login.slice(0, 2).toUpperCase() || "AD")}</span><div class="profile-copy"><div class="profile-label" title="${esc(admin?.login)}">Адміністратор</div><div class="profile-caption">Повний доступ</div></div></div><button class="navitem" data-action="logout" title="Вихід">${icon('logout')}<span class="nav-label">Вихід</span></button></div></aside><main class="main"><div class="mobile-header"><button class="icon-button" data-action="drawer" aria-label="Відкрити меню">${icon('menu')}</button>${brand()}${bell()}</div><header class="topbar"><nav class="breadcrumbs" aria-label="Навігаційний шлях"><button class="icon-button" data-action="back" aria-label="Назад">${icon('back')}</button><a href="#dashboard">Адміністрування</a><span>/</span>${form?'<a href="#licenses">Ліцензії</a><span>/</span>':''}<span class="crumb-current" aria-current="page">${current}</span></nav><div class="top-actions">${bell()}</div></header>${form?formPage(id,page):page==='license'?licensePage():page==='dashboard'?dashboardPage():listPage()}<p class="demo-note">${icon('shield')}Robocode XR 2026</p></main></div>`;
if(form){const f=document.querySelector('#license-form');if (!f) return;
 f.addEventListener('submit',submitForm);
 f.addEventListener('input', e => { if (e.target.id === 'country-search') filterCountries(e.target.value); if (e.target.id === 'leader_phone') formatPhone(e.target); if(e.target.name==='date')validateField('date'); if(e.target.dataset.touched)validateField(e.target.name); });
 f.addEventListener('change', e => { if(e.target.name==='country') { updateCountries(); formatPhone(f.elements.leader_phone); } if(e.target.name==='term-mode') setTermMode(e.target.value); });
 f.addEventListener('focusout',e=>{if(e.target.id==='leader_phone') formatPhone(e.target,true);if(e.target.name && e.target.name!=='leader_phone' && e.target.name!=='duration' && e.target.name!=='country' && e.target.name!=='term-mode'){e.target.dataset.touched='true';validateField(e.target.name)}});
 if(selectedCard && !selectedCard.expires_on) setDurationDisplay('perpetual','Безстроково'); else syncFromDate();updateCountries();updatePhoneFlag(f.elements.leader_phone);
}
window.scrollTo(0,0);
}

function bell() {
  const count = soon().length;
  return `<button class="icon-button" data-action="notifications" aria-label="Сповіщення (${count})">
    ${icon('bell')}${count ? '<span class="notifications-dot"></span>' : ''}
  </button>`;
}
function heading(title,description,button=true,eyebrow='Керування доступом'){return `<div class="page-heading"><div>${eyebrow?`<p class="eyebrow">${eyebrow}</p>`:''}<h1>${title}</h1><p class="subtitle">${description}</p></div>${button?btn('Створити нову ліцензію','data-action="create"','primary','plus'):''}</div>`}

function chartPoints(trend, width, height, max) {
  return trend.map((point, index) => [
    index * width / (trend.length - 1),
    height - point.seats / max * height,
  ]);
}

function seatsChart() {
  const trend = summary.trend;
  const max = Math.max(1, ...trend.map(point => point.seats));
  const points = chartPoints(trend, 280, 80, max * 1.15);
  return `<svg class="metric-chart" viewBox="0 0 280 96" preserveAspectRatio="none" aria-hidden="true">
    <defs><linearGradient id="seats-area-grad" x2="0" y2="1">
      <stop stop-color="#1646fe" stop-opacity="0.18"/>
      <stop offset="100%" stop-color="#1646fe" stop-opacity="0.01"/>
    </linearGradient></defs>
    <polygon points="0,96 ${points.join(' ')} 280,96" fill="url(#seats-area-grad)" stroke="none"/>
    <polyline points="${points.join(' ')}" fill="none" stroke="#1646fe" stroke-opacity="0.28"
      stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`;
}

function dailyChart() {
  const trend = summary.trend;
  const max = Math.max(4, Math.ceil(Math.max(...trend.map(point => point.seats)) / 4) * 4);
  const yTicks = [max, max * .75, max * .5, max * .25, 0];
  const indices = [0, .25, .5, .75, 1].map(fraction => Math.round(fraction * (trend.length - 1)));
  const points = chartPoints(trend, 960, 200, max);
  return `<section class="surface daily-chart" aria-labelledby="daily-chart-title">
    <h2 id="daily-chart-title">Динаміка ліцензійних місць</h2>
    <p class="subtitle">Загальна квота за останні ${trend.length} днів</p>
    <div class="daily-plot" aria-hidden="true">
      <div class="daily-y-axis">${yTicks.map(tick => `<span>${tick}</span>`).join('')}</div>
      <div class="daily-graph">
        <svg viewBox="0 0 960 200" preserveAspectRatio="none">
          ${yTicks.map((_, index) => `<line x1="0" x2="960" y1="${index * 50}" y2="${index * 50}"/>`).join('')}
          <polygon points="0,200 ${points.join(' ')} 960,200"/>
          <polyline points="${points.join(' ')}"/>
        </svg>
        <div class="daily-x-axis">${indices.map(index => {
          const percent = index * 100 / (trend.length - 1);
          return `<span style="left:${percent}%">${esc(dateFormat(trend[index].date).slice(0, 5))}</span>`;
        }).join('')}</div>
      </div>
    </div>
    <details class="daily-data">
      <summary>Дані за днями</summary>
      <table><thead><tr><th>Дата</th><th>Ліцензійні місця</th><th>Активні ліцензії</th></tr></thead>
      <tbody>${trend.map(point => `<tr><th scope="row">${esc(dateFormat(point.date))}</th>
        <td>${point.seats}</td><td>${point.active_licenses}</td></tr>`).join('')}</tbody></table>
    </details>
  </section>`;
}

function metrics() {
  const items = [
    ['Активні ліцензії', summary.active_licenses, 'Викладачів із доступом', 'list', ''],
    ['Ліцензійні місця', summary.seats, 'Квота одночасних учнівських сесій', 'users', 'metric-chart-card'],
    ['Завершуються скоро', summary.expiring_soon, 'Протягом наступних 7 днів', 'clock', 'metric-danger'],
  ];
  return `<div class="metrics">${items.map(([label, value, hint, ico, cls]) =>
    `<article class="metric ${cls}">${cls === 'metric-chart-card' ? seatsChart() : ''}
      <div class="metric-inner"><div class="metric-top">${label}<span class="metric-icon">${icon(ico)}</span></div>
      <div class="metric-value">${value}</div><p class="metric-foot">${hint}</p></div></article>`
  ).join('')}</div>`;
}

function expiry(license) {
  if (isPerpetual(license.date)) return '<span class="expiry">Безстроково</span>';
  const days = diffDays(today, license.date);
  const cutoff = nextDayFormat(license.date);
  const note = days === 0 ? 'Останній день' : `До завершення: ${days} ${pluralDays(days)}`;
  return `<span class="expiry" title="Завершується о 00:00 ${cutoff}">
    ${dateFormat(license.date)}${days <= 7 ? `<span class="soon">${note}</span>` :
      `<span class="expiry-note">до 00:00 ${cutoff}</span>`}</span>`;
}

function archiveExpiry(license) {
  if (license.status === 'revoked') {
    const day = new Intl.DateTimeFormat('uk-UA', {timeZone: summary.timezone}).format(new Date(license.archivedAt));
    return `<span class="expiry"><span class="archive-status deleted">Видалена</span><span class="expiry-note">${esc(day)}</span></span>`;
  }
  return `<span class="expiry">${dateFormat(license.date)}<span class="expiry-note">Термін минув</span></span>`;
}
const more=l=>`<button class="row-button" data-action="more" data-id="${l.id}" aria-label="Дії з ліцензією ${esc(l.school)}" aria-expanded="false">${icon('more')}</button>`;
function pagerFooter(kind,pg,perPage,unitLabel){return `<footer class="table-footer"><span>Показано ${pg.start}–${pg.end} із ${pg.total} ${unitLabel}</span><div class="pager-controls"><label class="pager-size"><span>На сторінці:</span><select data-pager-size="${kind}" aria-label="Кількість записів на сторінці">${[5,10,20].map(n=>`<option value="${n}" ${perPage===n?'selected':''}>${n}</option>`).join('')}</select></label><div class="pager-buttons" role="navigation" aria-label="Пагінація">${`<button type="button" class="pager-btn" data-action="page" data-kind="${kind}" data-page="${pg.current-1}" ${pg.current<=1?'disabled':''} aria-label="Попередня сторінка">‹</button>`}${Array.from({length:pg.pages},(_,i)=>i+1).map(n=>`<button type="button" class="pager-btn ${n===pg.current?'active':''}" data-action="page" data-kind="${kind}" data-page="${n}" ${n===pg.current?'aria-current="page"':''}>${n}</button>`).join('')}${`<button type="button" class="pager-btn" data-action="page" data-kind="${kind}" data-page="${pg.current+1}" ${pg.current>=pg.pages?'disabled':''} aria-label="Наступна сторінка">›</button>`}</div></div></footer>`}
function listPage(){const activeList=active(),archiveList=archived();const pgActive=paginate(activeList,activePage,activePerPage),pgArchive=paginate(archiveList,archivePage,archivePerPage);activePage=pgActive.current;archivePage=pgArchive.current;return `${heading('Список ліцензій','Додавайте викладачів. Відкривайте можливості для навчання.',true,'')}${metrics()}<section class="surface list-surface"><div class="table-toolbar"><div class="table-title"><h2>Активні ліцензії</h2><span class="pill">${activeList.length} ліцензій</span></div></div>${activeList.length?`<div class="table-wrap"><table class="table"><colgroup><col style="width:34%"><col style="width:23%"><col style="width:19%"><col style="width:17%"><col style="width:7%"></colgroup><thead><tr><th>Компанія</th><th>Пошта викладача</th><th>Діє до</th><th>Кількість місць</th><th aria-label="Дії"></th></tr></thead><tbody>${pgActive.slice.map(l=>`<tr class="license-row" data-href="#license/${esc(l.uuid)}"><td><div class="school-cell"><span class="school-avatar">${esc(l.school.slice(0,2).toUpperCase())}</span><div><div class="school-name"><a href="#license/${esc(l.uuid)}">${esc(l.school)}</a></div><div class="school-meta">#RX-${String(l.id).padStart(3,'0')}</div></div></div></td><td><span class="email" title="${esc(l.email)}">${esc(shortEmail(l.email))}</span></td><td>${expiry(l)}</td><td><span class="seat-badge">${l.seats} місць</span></td><td>${more(l)}</td></tr>`).join('')}</tbody></table></div><div class="list-cards">${pgActive.slice.map(l=>`<article class="license-card" data-href="#license/${esc(l.uuid)}"><div class="card-top"><div><h3 class="school-name"><a href="#license/${esc(l.uuid)}">${esc(l.school)}</a></h3><p class="email" title="${esc(l.email)}">${esc(shortEmail(l.email))}</p></div>${more(l)}</div><div class="card-bottom"><span>${expiry(l)}</span><span class="seat-badge">${l.seats} місць</span></div></article>`).join('')}</div>`:`<div class="empty"><h2>Поки немає активних ліцензій</h2><p>Створіть першу, щоб надати викладачу доступ.</p>${btn('Створити ліцензію','data-action="create"','primary','plus')}</div>`}${pagerFooter('active',pgActive,activePerPage,'ліцензій')}</section><section class="surface list-surface archive-surface"><div class="table-toolbar"><div class="table-title"><h2>Архів ліцензій</h2><span class="pill pill-muted">${archiveList.length} записів</span></div></div>${archiveList.length?`<div class="table-wrap"><table class="table"><colgroup><col style="width:36%"><col style="width:25%"><col style="width:21%"><col style="width:18%"></colgroup><thead><tr><th>Компанія</th><th>Пошта викладача</th><th>Завершилася</th><th>Кількість місць</th></tr></thead><tbody>${pgArchive.slice.map(l=>`<tr><td><div class="school-cell"><span class="school-avatar muted-avatar">${esc(l.school.slice(0,2).toUpperCase())}</span><div><div class="school-name">${esc(l.school)}</div><div class="school-meta">#RX-${String(l.id).padStart(3,'0')}</div></div></div></td><td><span class="email" title="${esc(l.email)}">${esc(shortEmail(l.email))}</span></td><td>${archiveExpiry(l)}</td><td><span class="seat-badge seat-muted">${l.seats} місць</span></td></tr>`).join('')}</tbody></table></div><div class="list-cards">${pgArchive.slice.map(l=>`<article class="license-card"><div class="card-top"><div><h3 class="school-name">${esc(l.school)}</h3><p class="email" title="${esc(l.email)}">${esc(shortEmail(l.email))}</p></div></div><div class="card-bottom"><span>${archiveExpiry(l)}</span><span class="seat-badge seat-muted">${l.seats} місць</span></div></article>`).join('')}</div>`:`<div class="empty"><h2>Архів порожній</h2><p>Сюди потрапляють прострочені або припинені ліцензії.</p></div>`}${pagerFooter('archive',pgArchive,archivePerPage,'в архіві')}</section>`}
function durationField(){return `<div class="field" id="field-duration"><label for="duration">Тривалість ліцензії в днях<span class="required">Обов’язково</span></label><div class="select-wrap"><button type="button" id="duration" class="select-trigger is-placeholder" data-action="duration-toggle" aria-haspopup="listbox" aria-expanded="false" aria-describedby="duration-help"><span id="duration-label">Оберіть тривалість</span><span class="select-chevron" aria-hidden="true">${icon('chevronDown')}</span></button><input type="hidden" id="duration-value" name="duration" value=""><div id="duration-slot"></div></div><div class="field-help" id="duration-help"><span id="duration-help-text">Або оберіть конкретну дату в календарі.</span></div></div>`}

function formPage(id,page){
  const edit=page==='edit', c=edit?selectedCard:null;
  if(edit && (!c || c.status!=='active')) return '<div class="empty">Активну ліцензію не знайдено. <a href="#licenses">Повернутися до списку</a></div>';
  const v=c||{}, recipient=Boolean(v.recipient_email || v.recipient_name);
  return `${heading(edit?'Редагувати ліцензію':'Нова ліцензія',edit?'Оновіть параметри доступу.':'Додайте контакт і визначте умови доступу.',false)}
  <section class="surface form-surface"><form id="license-form" novalidate data-edit="${edit?esc(id):''}">
  <div id="form-alert" hidden class="form-alert" role="alert"></div>
  ${field('school','Компанія',v.company||'','Назва компанії','text','До 50 символів','maxlength="50" autocomplete="organization"')}
  <h2 class="contact-heading">Контакт замовника</h2>
  ${field('leader_name','ПІБ керівника',v.leader_name||'','Ім’я та прізвище','text','','autocomplete="name" maxlength="200"')}
  ${field('leader_email','Пошта керівника',v.leader_email||v.teacher_email||'','name@example.com','email','','autocomplete="email" maxlength="254"')}
  <div class="contact-row"><div class="field"><label for="leader_phone">Номер телефону керівника <span class="required">Необов’язково</span></label><div class="phone-input"><span id="phone-country" class="phone-country" aria-live="polite" hidden></span><input id="leader_phone" name="leader_phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="40" value="${esc(v.leader_phone||'')}" aria-describedby="phone-help"></div><div class="field-help" id="phone-help">Введіть номер із кодом країни або виберіть одну країну.</div></div>
  <div class="field" id="field-countries"><label id="countries-label" for="country-toggle">Країна <span class="required">Обов’язково</span></label>
  <details class="country-picker" id="country-picker"><summary id="country-toggle" class="select-trigger" aria-labelledby="countries-label countries-selected"><span id="countries-selected" class="country-selected">Оберіть країни</span><span class="select-chevron">${icon('chevronDown')}</span></summary>
  <div class="country-dropdown"><label for="country-search" class="visually-hidden">Пошук країни</label><input id="country-search" type="search" placeholder="Пошук країни" autocomplete="off" aria-describedby="countries-error" aria-controls="country-options">
  <div id="country-options" class="country-options" role="group" aria-label="Країни">${countries.map(country=>`<label class="country-option"><input type="checkbox" name="country" value="${esc(country.code)}" ${(v.countries||[]).includes(country.code)?'checked':''}><span class="country-flag" aria-hidden="true">${countryFlag(country.code)}</span><span class="country-name">${esc(country.name)}</span></label>`).join('')}</div>
  </div></details><p class="field-error" id="countries-error" aria-live="polite"></p></div></div>
  <div id="recipient-section" ${recipient?'':'hidden'}><h2 class="contact-heading">Контакти отримувача ліцензії</h2>
  ${field('recipient_name','ПІБ',v.recipient_name||'','Ім’я та прізвище','text','','maxlength="200"')}
  ${field('recipient_email','Пошта',v.recipient_email||'','name@example.com','email','','maxlength="254"')}
  <button type="button" class="button secondary" data-action="remove-recipient">Прибрати отримувача</button></div>
  <button type="button" class="button secondary" data-action="add-recipient" ${recipient?'hidden':''}>${icon('plus')}Додати отримувача ліцензії</button>
  <h2 class="contact-heading">Налаштування ліцензії</h2>
  ${field('seats','Кількість місць',v.seats||'','Від 1 до 100','number','Одночасні учнівські сесії.','min="1" max="100" step="1" inputmode="numeric"')}
  <fieldset class="term-choice"><legend>Строк ліцензії</legend><div class="term-switch"><label><input type="radio" name="term-mode" value="preset" ${!v.expires_on?'checked':''}><span>Обрати тривалість</span></label><label><input type="radio" name="term-mode" value="date" ${v.expires_on?'checked':''}><span>Вибрати кінцеву дату</span></label></div></fieldset>
  <div id="term-preset" ${v.expires_on?'hidden':''}>${durationField()}</div>
  <div id="term-date" ${v.expires_on?'':'hidden'}>${field('date','Кінцева дата',dateFormat(v.expires_on||''),'ДД.ММ.РРРР','text','Діє включно до кінця дня.','autocomplete="off"')}</div>
  <p class="field-error" id="term-error" aria-live="polite"></p>
  <div class="form-actions">${btn(edit?'Зберегти зміни':'Створити','id="submit-license"','primary','check').replace('type="button"','type="submit"')}${btn('Скасувати','data-action="cancel"','secondary')}</div></form></section>`;
}
function filterCountries(query) {
 const needle=query.trim().toLocaleLowerCase('en');
 document.querySelectorAll('.country-option').forEach(option => {option.hidden=!option.querySelector('.country-name').textContent.toLocaleLowerCase('en').includes(needle)});
}
function updateCountries() {
 const selected=[...document.querySelectorAll('[name=country]:checked')].map(el=>`${countryFlag(el.value)} ${el.parentElement.querySelector('.country-name').textContent.trim()}`);
 document.querySelector('#countries-selected').textContent=selected.join(', ') || 'Оберіть країни';
 if(selected.length) document.querySelector('#countries-error').textContent='';
}
function updatePhoneFlag(input) {
 const selected = [...document.querySelectorAll('[name=country]:checked')];
 const region = selected.length === 1 ? selected[0].value : undefined;
 const raw = input.value.trim();
 const value = raw.startsWith('00') ? '+' + raw.slice(2) : raw;
 const formatter = new AsYouType(region);
 formatter.input(value);
 const code = value ? formatter.getCountry() : undefined;
 const flag = document.querySelector('#phone-country');
 flag.hidden = !code;
 flag.textContent = countryFlag(code);
 flag.setAttribute('aria-label', code ? new Intl.DisplayNames(['en'], {type:'region'}).of(code) : '');
}
function formatPhone(input, complete = false) {
 const raw = input.value;
 updatePhoneFlag(input);
 if (!raw || !/^[+\d\s().-]+$/.test(raw)) return;
 const selected = [...document.querySelectorAll('[name=country]:checked')];
 const region = selected.length === 1 ? selected[0].value : undefined;
 if (!region && !raw.trim().startsWith('+') && !raw.trim().startsWith('00')) return;
 const international = raw.trim().startsWith('00') ? '+' + raw.trim().slice(2) : raw;
 const digitsBeforeCursor = input.selectionStart == null ? null :
   (raw.slice(0, input.selectionStart).match(/[+\d]/g) || []).length;
 const parsed = complete ? parsePhoneNumberFromString(international, region) : null;
 const formatted = parsed && parsed.isValid()
   ? (international.startsWith('+') ? parsed.formatInternational() : parsed.formatNational())
   : new AsYouType(region).input(international);
 if (!formatted || formatted.replace(/\D/g, '') !== international.replace(/\D/g, '')) return;
 input.value = formatted;
 if (!complete && digitsBeforeCursor !== null && document.activeElement === input) {
   let seen = 0, position = 0;
   while (position < formatted.length && seen < digitsBeforeCursor) {
     if (/[+\d]/.test(formatted[position])) seen++;
     position++;
   }
   input.setSelectionRange(position, position);
 }
}
function setTermMode(mode) {
 document.querySelector('#term-preset').hidden=mode!=='preset';
 document.querySelector('#term-date').hidden=mode!=='date';
 document.querySelector('#term-error').textContent='';
 if (mode === 'preset' && document.querySelector('#duration-value').value === 'custom') {
   setDurationDisplay('', 'Оберіть тривалість');
 }
 if(mode==='date') {
   if (isPerpetual(document.querySelector('#date').value)) document.querySelector('#date').value = '';
   const d=parseDate(document.querySelector('#date').value.trim()) || today;
   calendarMonth=new Date(Number(d.slice(0,4)),Number(d.slice(5,7))-1,1);
   showCalendar();
 }
}
function licensePage() {
 const c=selectedCard;
 if(!c) return '<div class="empty"><h2>Ліцензію не знайдено</h2><a href="#licenses">Повернутися до списку</a></div>';
 const value=v=>esc(v||'—');
 const names=(c.countries||[]).map(code=>countries.find(country=>country.code===code)?.name||code).join(', ');
 const events=(Array.isArray(activity)?activity:activity.events||[]).slice().reverse();
 const labels={company:'Компанія',leader_name:'ПІБ керівника',leader_email:'Пошта керівника',leader_phone:'Телефон',countries:'Країни',recipient_name:'ПІБ отримувача',recipient_email:'Пошта отримувача',seats:'Кількість місць',expires_on:'Дата завершення',teacher_email:'Пошта доступу'};
 const display=value=>Array.isArray(value)?value.map(code=>countries.find(item=>item.code===code)?.name||code).join(', '):value==null||value===''?'—':String(value);
 const describe=e=>{
  if(e.action==='created'){
   return ['company','seats'].filter(key => key in (e.changes||{})).map(key => {
    const entry=e.changes[key];
    const value=entry !== null && typeof entry === 'object' && !Array.isArray(entry) && 'new' in entry ? entry.new : entry;
    return `<p>${esc(labels[key])}: ${esc(display(value))}</p>`;
   }).join('');
  }
  if(e.action==='message_sent'||e.action==='message_failed'){
   const details=e.changes||{};
   return `<p>Адреса: ${esc(details.email||'—')} · Статус: ${details.status==='sent'?'Надіслано':details.status==='failed'?'Помилка':esc(details.status||'—')}</p>${details.error?`<p>Причина: ${esc(details.error)}</p>`:''}`;
  }
  return Object.entries(e.changes||{}).map(([key,change]) => {
    const isDelta = change !== null && typeof change === 'object' && !Array.isArray(change) && ('new' in change || 'old' in change);
    return `<p>${esc(labels[key]||key)}: ${isDelta ? esc(display(change.old)) + ' → ' + esc(display(change.new)) : esc(display(change))}</p>`;
  }).join('');
 };
 const actions={created:'Ліцензію створено',updated:'Дані змінено',revoked:'Ліцензію припинено',message_sent:'Лист',message_failed:'Помилка надсилання листа',password_recovery_requested:'Запит на відновлення пароля'};
 return `${heading('Картка ліцензії',c.company,false)}
 <section class="surface details-card"><div class="details-heading"><h2>${esc(c.company)}</h2>
 ${c.status==='active'?btn('Редагувати',`data-action="edit-card" data-uuid="${esc(c.uuid)}"`,'secondary','edit'):''}</div>
 <dl class="details-grid"><dt>Статус</dt><dd>${c.status==='active'?'Активна':c.status==='revoked'?'Видалена':'Термін минув'}</dd>
 <dt>ПІБ керівника</dt><dd>${value(c.leader_name)}</dd><dt>Пошта керівника</dt><dd>${value(c.leader_email||c.teacher_email)}</dd>
 <dt>Телефон</dt><dd>${value(c.leader_phone)}</dd><dt>Країни</dt><dd>${value(names)}</dd>
 <dt>ПІБ отримувача</dt><dd>${value(c.recipient_name)}</dd><dt>Пошта отримувача</dt><dd>${value(c.recipient_email)}</dd>
 <dt>Кількість місць</dt><dd>${c.seats}</dd><dt>Діє до</dt><dd>${c.expires_on?dateFormat(c.expires_on):'Безстроково'}</dd></dl></section>
 <section class="surface details-card"><h2>Листи</h2><p class="subtitle">Локальна імітація надсилання</p>
 ${messages.length ? messages.map(message => {
   const status = ({sent:'Надіслано', failed:'Помилка', pending:'Очікує надсилання'})[message.status] || message.status;
   const kind = message.kind === 'password_setup' ? 'Встановлення пароля' : 'Призначення ліцензії';
   let link = '';
   if (message.kind === 'password_setup' && /^\/teacher\/#setup\/[A-Za-z0-9_-]{43}$/.test(message.body || '')) {
     link = `<label class="message-link-label">Одноразове посилання<input type="text" readonly value="${esc(new URL(message.body,location.origin).href)}"></label>`;
   }
   return `<article class="activity"><h3>${esc(kind)}</h3><p>${esc(message.email)} · ${esc(status)} · ${esc(new Date(message.created_at).toLocaleString('uk-UA'))}</p>
   ${message.error ? `<p>Причина: ${esc(message.error)}</p>` : ''}
   ${link}
   ${message.status === 'failed' && c.status === 'active' ? btn('Повторити надсилання',`data-action="retry-message" data-message-id="${message.id}" data-uuid="${esc(c.uuid)}"`,'secondary') : ''}
   </article>`;
 }).join('') : '<p class="subtitle">Листів поки немає.</p>'}</section>
 <section class="surface details-card activity-log"><h2 id="activity-log-title">Журнал активності</h2>
 <div class="activity-log-scroll" role="region" aria-labelledby="activity-log-title" tabindex="0">
 ${events.length?events.map(e=>`<article class="activity"><div class="activity-log-header"><h3>${esc(actions[e.action]||e.action||'')}</h3><time datetime="${esc(e.occurred_at||e.created_at)}">${esc(new Date(e.occurred_at||e.created_at).toLocaleString('uk-UA'))}</time></div>
 ${describe(e)}</article>`).join(''):'<p class="subtitle">Записів поки немає.</p>'}</div></section>`;
}
function field(name,label,value,placeholder,type,hint,attrs=''){return `<div class="field" id="field-${name}"><label for="${name}">${label}<span class="required">Обов’язково</span></label><div class="${name==='date'?'date-wrap':''}"><input id="${name}" name="${name}" type="${type}" value="${esc(value)}" placeholder="${placeholder}" ${attrs} required aria-describedby="${name}-help ${name}-error" aria-invalid="false">${name==='date'?`<button type="button" class="date-button" data-action="calendar" aria-label="Відкрити календар" aria-expanded="false">${icon('calendar')}</button><div id="calendar-slot"></div>`:''}</div><div class="field-help" id="${name}-help"><span id="${name}-help-text">${hint}</span>${name==='school'?`<span id="school-count">${Array.from(value).length} / 50</span>`:''}</div><p class="field-error" id="${name}-error" aria-live="polite"></p></div>`}
export function parseDate(text){if(!/^\d{2}\.\d{2}\.\d{4}$/.test(text))return null;const [d,m,y]=text.split('.').map(Number);const date=new Date(y,m-1,d);if(date.getFullYear()!==y||date.getMonth()!==m-1||date.getDate()!==d)return null;return `${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`}
export function validation(name,value){value=String(value??'').trim();if(!value)return 'Заповніть це поле.';if(name==='school'&&Array.from(value).length>50)return 'Назва компанії має містити не більше 50 символів.';if(['email','leader_email','recipient_email'].includes(name)&&(value.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)))return 'Введіть email у форматі name@example.com.';if(name==='seats'&&(!/^\d+$/.test(value)||Number(value)<1||Number(value)>100))return 'Вкажіть ціле число від 1 до 100.';if(name==='date'){if(isPerpetual(value))return '';const d=parseDate(value);if(!d)return 'Вкажіть дату (ДД.ММ.РРРР) або «Безстроково».';if(today && d<today)return 'Дата не може бути раніше ' + dateFormat(today) + '.';if(d>'9998-12-31')return 'Вкажіть дату не пізніше 31.12.9998.';}return '';}
function validateField(name){const el=document.querySelector(`[name="${name}"]`);if(!el)return true;const message=validation(name,el.value);el.setAttribute('aria-invalid',Boolean(message));const errEl=document.querySelector('#'+name+'-error');if(errEl)errEl.textContent=message;return !message;}


async function submitForm(event) {
 event.preventDefault();const form=event.currentTarget, button=form.querySelector('#submit-license');
 if(button.disabled)return;
 const hasRecipient=!form.querySelector('#recipient-section').hidden;
 const names=['school','leader_name','leader_email','seats',...(hasRecipient?['recipient_name','recipient_email']:[])];
 const invalid=names.filter(name=>!validateField(name));
 const selected=[...form.querySelectorAll('[name=country]:checked')].map(input=>input.value);
 if(!selected.length){form.querySelector('#countries-error').textContent='Оберіть хоча б одну країну.';invalid.push('country-toggle')}
 const mode=form.elements['term-mode'].value;
 const preset=form.querySelector('#duration-value').value;
 if(mode==='date') {
   const dateField=form.elements.date;
   const iso=parseDate(dateField.value.trim());
   if(!iso || iso<today || iso>'9998-12-31') {
     form.querySelector('#date-error').textContent = !iso ? 'Вкажіть дату у форматі ДД.ММ.РРРР.' : 'Оберіть коректну майбутню дату.';
     dateField.setAttribute('aria-invalid', 'true');
     invalid.push('date');
   } else validateField('date');
 }
 if(mode==='preset'&&!preset){form.querySelector('#term-error').textContent='Оберіть тривалість.';invalid.push('duration')}
 const alert=form.querySelector('#form-alert');
 if(invalid.length){alert.textContent='Перевірте виділені поля.';alert.hidden=false;document.getElementById(invalid[0])?.focus();return}
 alert.hidden=true;button.disabled=true;
 const id=form.dataset.edit;
 const data={company:form.elements.school.value.trim(),leader_name:form.elements.leader_name.value.trim(),
 leader_email:form.elements.leader_email.value.trim(),leader_phone:form.elements.leader_phone.value.trim()||null,
 countries:selected,recipient_name:hasRecipient?form.elements.recipient_name.value.trim():null,
 recipient_email:hasRecipient?form.elements.recipient_email.value.trim():null,seats:Number(form.elements.seats.value)};
 if(mode==='preset')data.duration=preset;else data.expires_on=parseDate(form.elements.date.value.trim());
 try {
 let headers = {};
 if (!id) {
   const signature = JSON.stringify(data);
   if (!createRequest || createRequest.signature !== signature) createRequest = {signature, key: crypto.randomUUID()};
   headers = {'Idempotency-Key': createRequest.key};
 }
 const result=await adminApi(id?'/license-cards/'+id:'/license-cards',{method:id?'PUT':'POST',body:data,headers});
 createRequest = null;
 if(!id)activePage=1;
 navigate('license/'+result.uuid);
 toast(id?'Зміни збережено.':'Ліцензію створено.');
 } catch(error) {
 if(error.status===401){clearSession();return}
 const field=({company:'school',leader_email:'leader_email',recipient_email:'recipient_email',leader_name:'leader_name',recipient_name:'recipient_name',leader_phone:'leader_phone',countries:'countries',expires_on:'date',duration:'duration',seats:'seats'})[error.field];
 if(field&&form.querySelector('#'+field+'-error')) {form.querySelector('#'+field+'-error').textContent=error.message;form.elements[field]?.setAttribute('aria-invalid','true');form.elements[field]?.focus();alert.textContent='Перевірте виділені поля.'}
 else alert.textContent=error.message;
 alert.hidden=false;
 }finally{button.disabled=false}
}
function dashboardPage() {
  const expiring = soon();
  return `${heading('Дашборд', 'Ліцензії та квоти викладачів.', true, '')}
    ${metrics()}${dailyChart()}
    <div class="dashboard-grid">
      <section class="surface"><h2>Розподіл місць</h2><p class="subtitle">Квоти активних компаній</p>
      ${active().map(l => `<div class="allocation">
        <div class="allocation-label"><span>${esc(l.school)}</span><b>${l.seats} місць</b></div>
        <div class="bar-track"><div class="bar-value" style="width:${l.seats}%"></div></div>
      </div>`).join('') || '<p class="subtitle">Активних ліцензій поки немає.</p>'}
      </section>
      <section class="surface"><h2>Потребує уваги</h2>
      ${expiring.map(l => `<div class="activity"><span class="pill">Діє до ${dateFormat(l.date)}</span>
        <h3 style="margin-top:13px">${esc(l.school)}</h3><p>${esc(shortEmail(l.email))} · ${l.seats} місць</p>
        <button class="button secondary" style="margin-top:17px" data-action="edit" data-id="${l.id}">
          Переглянути ліцензію</button></div>`).join('') ||
        '<p class="subtitle">Найближчими днями ліцензії не завершуються.</p>'}
      </section>
    </div>`;
}
function closeFloating(){document.querySelectorAll('.popup').forEach(n=>n.remove());document.querySelectorAll('[data-action=more]').forEach(n=>n.setAttribute('aria-expanded','false'));document.querySelector('#calendar-slot')?.replaceChildren();document.querySelector('[data-action=calendar]')?.setAttribute('aria-expanded','false');document.querySelector('#duration-slot')?.replaceChildren();document.querySelector('[data-action=duration-toggle]')?.setAttribute('aria-expanded','false');}
function toast(message, failed = false){document.querySelector('.toast')?.remove();clearTimeout(toastTimer);const n=document.createElement('div');n.className=failed?'toast toast-error':'toast';n.setAttribute('role',failed?'alert':'status');n.innerHTML=icon(failed?'close':'check')+esc(message);document.body.append(n);toastTimer=setTimeout(()=>n.remove(),4500);}
function showMenu(el){const id=Number(el.dataset.id);const was=el.getAttribute('aria-expanded')==='true';closeFloating();if(was)return;el.setAttribute('aria-expanded','true');const n=document.createElement('div');n.className='popup';n.setAttribute('role','menu');n.innerHTML=`<button role="menuitem" data-action="edit" data-id="${id}">${icon('edit')}Редагувати</button><button role="menuitem" class="danger" data-action="delete" data-id="${id}">${icon('trash')}Видалити</button>`;const r=el.getBoundingClientRect();n.style.right=Math.max(18,innerWidth-r.right)+'px';n.style.top=Math.min(r.bottom+7,innerHeight-160)+'px';document.body.append(n);n.querySelector('button').focus();lastFocus=el;}

function notifications() {
  const exists = document.querySelector('.notifications-panel');
  closeFloating();
  if (exists) return;
  const panel = document.createElement('section');
  panel.className = 'popup notifications-panel';
  panel.setAttribute('aria-label', 'Сповіщення');
  panel.innerHTML = `<div class="notification-head"><h2>Сповіщення</h2></div>
    ${soon().map(l => `<div class="notification-item"><h3>Ліцензія скоро завершується</h3>
      <p>${esc(l.school)} · до 00:00 ${nextDayFormat(l.date)}</p>
      <button class="text-link" data-action="edit" data-id="${l.id}">Переглянути ліцензію →</button></div>`
    ).join('') || '<div class="notification-item"><p>Немає ліцензій, що скоро завершуються.</p></div>'}`;
  document.body.append(panel);
}
function modal(type,id){closeFloating();lastFocus=document.activeElement;const l=licenses.find(l=>l.id===id);const n=document.createElement('div');n.className='modal-backdrop';n.innerHTML=`<section class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div class="modal-icon">${icon(type==='delete'?'trash':'logout')}</div><h2 id="modal-title">${type==='delete'?'Припинити ліцензію?':'Вийти з панелі?'}</h2>${type==='delete'?`<strong>${esc(l.school)}</strong><p>Ліцензія перейде до архіву зі статусом «Видалена».</p>`:'<p>Для повернення потрібно буде увійти знову.</p>'}<div class="modal-actions">${btn('Скасувати','data-action="modal-close"','secondary')}${btn(type==='delete'?'Так, видалити':'Вийти',`data-action="${type==='delete'?'delete-confirm':'logout-confirm'}" data-id="${id}"`,type==='delete'?'danger':'primary')}</div></section>`;document.body.append(n);n.querySelector('button').focus();}
function closeModal(){const modal=document.querySelector('.modal-backdrop');if(modal){modal.remove();if(lastFocus?.isConnected)lastFocus.focus();}}
function showCalendar(){const slot=document.querySelector('#calendar-slot');const y=calendarMonth.getFullYear(),m=calendarMonth.getMonth();const names=['Січень','Лютий','Березень','Квітень','Травень','Червень','Липень','Серпень','Вересень','Жовтень','Листопад','Грудень'];const first=(new Date(y,m,1).getDay()+6)%7,count=new Date(y,m+1,0).getDate(),selected=parseDate(document.querySelector('#date').value.trim());let cells=['Пн','Вт','Ср','Чт','Пт','Сб','Нд'].map(d=>`<span class="weekday">${d}</span>`).join('')+'<span></span>'.repeat(first);for(let d=1;d<=count;d++){const iso=`${y}-${String(m+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`;cells+=`<button type="button" data-action="pick-date" data-date="${iso}" aria-label="${dateFormat(iso)}" ${iso<today?'disabled':''} class="${iso===selected?'selected':''}">${d}</button>`;}slot.innerHTML=`<div class="calendar" role="dialog" aria-label="Календар"><div class="calendar-top"><button type="button" data-action="month-prev" aria-label="Попередній місяць">‹</button><span>${names[m]} ${y}</span><button type="button" data-action="month-next" aria-label="Наступний місяць">›</button></div><div class="calendar-grid">${cells}</div><button type="button" class="calendar-today" data-action="pick-date" data-date="${today}">Сьогодні · ${dateFormat(today)}</button></div>`;document.querySelector('[data-action=calendar]').setAttribute('aria-expanded','true');}
document.addEventListener('change',e=>{const sizeSel=e.target.closest('[data-pager-size]');if(!sizeSel)return;const val=Number(sizeSel.value)||5;if(sizeSel.dataset.pagerSize==='active'){activePerPage=val;activePage=1;}else{archivePerPage=val;archivePage=1;}render();});
document.addEventListener('click', e => {
  const row = e.target.closest('[data-href]');
  if (row && !e.target.closest('a, button, input, select')) location.hash = row.dataset.href;
});
document.addEventListener('click',e=>{const picker=document.querySelector('#country-picker[open]');if(picker&&!picker.contains(e.target))picker.open=false;const el=e.target.closest('[data-action]');if(!el){if(!e.target.closest('.popup,.date-wrap,.select-wrap'))closeFloating();return;}const a=el.dataset.action,id=Number(el.dataset.id);switch(a){case'create':createRequest=null;navigate('create');break;case'edit-card':navigate('edit/'+el.dataset.uuid);break;case'retry-message':retryMessage(el);break;
case'add-recipient':document.querySelector('#recipient-section').hidden=false;el.hidden=true;document.querySelector('#recipient_name').focus();break;
case'remove-recipient':document.querySelector('#recipient-section').hidden=true;document.querySelector('[data-action=add-recipient]').hidden=false;document.querySelector('#recipient_name').value='';document.querySelector('#recipient_email').value='';break;case'edit':navigate('edit/'+licenses.find(l=>l.id===id)?.uuid);break;case'cancel':navigate('licenses');break;case'back':navigate(route().page==='licenses'?'dashboard':'licenses');break;case'collapse':if(innerWidth<=700){drawer=false;document.querySelector('#shell').classList.remove('drawer-open')}else if(innerWidth<=1150){expanded=!expanded;document.querySelector('#shell').classList.toggle('expanded',expanded)}else{collapsed=!collapsed;document.querySelector('#shell').classList.toggle('collapsed',collapsed)}el.setAttribute('aria-expanded',innerWidth<=1150?expanded:!collapsed);break;case'drawer':drawer=true;document.querySelector('#shell').classList.add('drawer-open');break;case'drawer-close':drawer=false;document.querySelector('#shell').classList.remove('drawer-open');break;case'more':showMenu(el);break;case'notifications':notifications();break;case'teacher-setup':showTeacherSetup(id);break;case'delete':modal('delete',id);break;case'delete-confirm':confirmArchive(el,id);break;case'modal-close':closeModal();break;case'logout':modal('logout');break;case'logout-confirm':confirmLogout(el);break;case'retry':start();break;case'page':if(el.dataset.kind==='active')activePage=Number(el.dataset.page)||1;else archivePage=Number(el.dataset.page)||1;render();break;case'duration-toggle':if(document.querySelector('.duration-menu'))closeFloating();else{closeFloating();showDurationMenu();}break;case'pick-duration':syncFromDuration(el.dataset.value);document.querySelector('#term-error').textContent='';closeFloating();document.querySelector('#duration')?.focus();break;case'calendar':if(document.querySelector('.calendar'))closeFloating();else{closeFloating();const d=parseDate(document.querySelector('#date').value.trim());calendarMonth=d?new Date(Number(d.slice(0,4)),Number(d.slice(5,7))-1,1):new Date(Number(today.slice(0,4)),Number(today.slice(5,7))-1,1);showCalendar()}break;case'month-prev':calendarMonth=new Date(calendarMonth.getFullYear(),calendarMonth.getMonth()-1,1);showCalendar();break;case'month-next':calendarMonth=new Date(calendarMonth.getFullYear(),calendarMonth.getMonth()+1,1);showCalendar();break;case'pick-date':document.querySelector('#date').value=dateFormat(el.dataset.date);validateField('date');closeFloating();document.querySelector('#date').focus();break;}});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){const picker=document.querySelector('#country-picker[open]');if(picker){picker.open=false;picker.querySelector('summary').focus()}closeFloating();closeModal();document.querySelector('#shell')?.classList.remove('drawer-open');lastFocus?.focus();}if(e.key==='Tab'){const m=document.querySelector('.modal');if(m){const all=[...m.querySelectorAll('button')];if(e.shiftKey&&document.activeElement===all[0]){e.preventDefault();all.at(-1).focus()}else if(!e.shiftKey&&document.activeElement===all[-1]){e.preventDefault();all[0].focus()}}}});
async function showTeacherSetup(id) {
  const license = licenses.find(item => item.id === id);
  if (!license) return;
  closeFloating();
  closeModal();
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `<section class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
    <h2 id="modal-title">Посилання для пароля</h2>
    <p>Передайте посилання викладачу ${esc(license.email)}. Воно діє 24 години та відкривається для одного встановлення пароля.</p>
    <div id="teacher-setup-link" class="field" hidden>
      <label for="teacher-setup-url">Одноразове посилання</label>
      <input id="teacher-setup-url" type="url" readonly>
    </div>
    <p id="teacher-setup-status" role="status">Створюємо посилання…</p>
    <div class="modal-actions"><button type="button" class="button secondary" data-action="modal-close">Закрити</button>
      <button type="button" class="button primary" id="teacher-setup-copy" disabled>Копіювати</button></div>
  </section>`;
  document.body.append(backdrop);
  backdrop.querySelector('[data-action=modal-close]').focus();
  const status = backdrop.querySelector('#teacher-setup-status');
  const input = backdrop.querySelector('#teacher-setup-url');
  const copy = backdrop.querySelector('#teacher-setup-copy');

  try {
    const result = await adminApi('/licenses/' + id + '/teacher-setup', {method: 'POST'});
    if (!backdrop.isConnected) return;
    input.value = new URL(result.path, location.origin).href;
    backdrop.querySelector('#teacher-setup-link').hidden = false;
    status.textContent = 'Попереднє посилання для цієї ліцензії втратило чинність.';
    copy.disabled = false;
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(input.value);
        status.textContent = 'Посилання скопійовано.';
      } catch {
        input.select();
        status.textContent = 'Скопіюйте виділене посилання.';
      }
    };
  } catch (error) {
    if (error.status === 401) clearSession();
    else status.textContent = error.message;
  }
}

async function retryMessage(button) {
  if (button.disabled) return;
  button.disabled = true;
  try {
    await adminApi('/license-cards/' + encodeURIComponent(button.dataset.uuid) + '/messages/' + encodeURIComponent(button.dataset.messageId) + '/retry', {method:'POST'});
    await loadPage();
    toast('Стан надсилання оновлено.');
  } catch (error) {
    if (error.status === 401) clearSession();
    else toast(error.message, true);
  } finally {
    button.disabled = false;
  }
}

async function confirmArchive(button, id) {
  if (button.disabled) return;
  button.disabled = true;
  try {
    const license = await adminApi('/licenses/' + id + '/archive', {method: 'POST'});
    archivePage = 1;
    closeModal();
    await loadPage();
    if (admin) toast(license.status === 'revoked' ?
      'Ліцензію припинено та перенесено до архіву.' : 'Термін дії ліцензії завершився.');
  } catch (error) {
    if (error.status === 401) clearSession();
    else toast(error.message, true);
  } finally {
    button.disabled = false;
  }
}

async function confirmLogout(button) {
  if (button.disabled) return;
  button.disabled = true;
  try {
    await adminApi('/auth/logout', {method: 'POST'});
    ++pageRequest;
    loginDestination = 'licenses';
    clearSession();
  } catch (error) {
    toast(error.message, true);
  } finally {
    button.disabled = false;
  }
}

window.addEventListener('hashchange', () => {
  if (route().page === 'login' && admin) {
    history.replaceState(null, '', '#licenses');
  }
  loadPage();
});
document.querySelector('#app').innerHTML = '<div class="load-state" role="status">Завантаження…</div>';
start();
