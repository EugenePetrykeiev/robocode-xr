import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';

const elements = new Map();
const handlers = new Map();
function element(key) {
  if (!elements.has(key)) elements.set(key, {
    innerHTML: '', content: '', open: false, value: '',
    classList: { toggle() {}, add() {}, remove() {} },
    addEventListener() {}, setAttribute() {}, focus() {}, select() {}, contains() { return false; },
    showModal() { this.open = true; }, close() { this.open = false; },
    querySelector(selector) { return selector === 'form' ? element('form') : element(selector); }
  });
  return elements.get(key);
}
const storage = new Map();
const context = vm.createContext({
  console, crypto: webcrypto, setTimeout, clearTimeout,
  localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k,v) => storage.set(k,v), removeItem: k => storage.delete(k) },
  location: { hash: '#login' },
  document: { querySelector: element, querySelectorAll: () => [], documentElement: {}, body: element('body'),
    activeElement: null, addEventListener: (event, fn) => { handlers.set(event, [...(handlers.get(event) || []), fn]); } },
  window: { addEventListener() {}, scrollTo() {} }, navigator: {}
});
for (const file of ['i18n.js','app.js']) vm.runInContext(fs.readFileSync(new URL('../dist/' + file, import.meta.url), 'utf8'), context);
const run = code => vm.runInContext(code, context);
assert.equal(run(`parseStudentRows('Анна,Лісова\\nОлег,Коваль').length`), 2);
assert.equal(run(`parseStudentRows('"Анна"\\t"Лісова"')[0].last_name`), 'Лісова');
assert.throws(() => run(`parseStudentRows('Анна')`));
run("language='en';render()");
assert.match(element('#app').innerHTML, /Sign in to the teacher portal/);
assert.equal(run('document.documentElement.lang'), 'en');
assert.match(element('#app').innerHTML, /id="login-form"/);
assert.match(element('#storage-notice').innerHTML, /Cookies and cache/);
run(`
  setTeacher({id:'teacher-id', email:'teacher@example.com', license:{seats:47}});
  classes = [{id:'class-id', name:'Робототехніка', seats:24, pin:'123456', completed:5,
     students:[{id:'student-id', name:'Учень', public_id:'RX-100001', levels:Array.from({length:16}, (_,i)=>({level:i+1,is_open:true,completed:false})), online:false, done:[5,4,3],
        access:Array.from({length:3}, () => Array(16).fill(true))}]}];
  expanded.add('class-id');
`);
assert.match(run('renderDashboard()'), /<strong>47<\/strong>/);
assert.match(run('renderDashboard()'), /Game data is not available yet/);

assert.match(run('renderDashboard()'), /Unlocked badges/);
assert.match(run('renderClasses()'), /Class management/);
assert.match(run('renderClass(classes[0])'), /Add student/);
assert.match(run('renderClass(classes[0])'), /Lock level/);
run('profileModal()');
assert.match(element('#modal').innerHTML, /<option value="Викладач" selected>Teacher<\/option>/);
run('classModal()');
assert.match(element('#modal').innerHTML, /Create class/);
run('recover()');
assert.match(element('#modal').innerHTML, /Reset password/);
assert.match(element('#modal').innerHTML, /name="email" type="email"/);
const click = (dataset) => {
  const button = { dataset, tagName: 'BUTTON', closest: () => null };
  for (const handler of handlers.get('click')) handler({ target: { closest: () => button } });
};
click({action: 'storage-details'});
assert.match(element('#modal').innerHTML, /Local storage/);
click({storageChoice: 'essential'});
assert.equal(element('#storage-notice').hidden, true);
assert.equal(storage.has('rx-language'), false);
click({storageChoice: 'preferences'});
assert.equal(storage.get('rx-language'), 'en');
click({delete: run('classes[0].id')});
assert.match(element('#modal').innerHTML, /Delete class/);
assert.doesNotMatch(element('#modal').innerHTML, /Видалити/);

// User content that happens to equal a translated label must remain unchanged.
run("classes[0].name='Викладач'; profile={first:'Фізика',last:'Коваль',role:'Викладач'}");
assert.match(run('renderClass(classes[0])'), /<h1>Викладач<\/h1>/);
assert.match(run('renderDashboard()'), /Welcome, Фізика!/);
assert.equal(run("ui`<b>${'Фізика'}</b><span>Фізика</span>`"), '<b>Фізика</b><span>Physics</span>');
run("language='uk';renderLogin()");
assert.match(element('#app').innerHTML, /Вхід в кабінет викладача/);
assert.doesNotMatch(element('#app').innerHTML, /Sign in to the teacher portal/);
for (const lang of ['de', 'es']) {
  assert.equal(run(`Object.keys(english).filter(key => !Object.hasOwn(translations.${lang}, key)).length`), 0);
  assert.equal(run(`Object.keys(translations.${lang}).length`), run('Object.keys(english).length'));
}

const login = element('#login-form');
login.elements = { email: { value: 'demo@example.com' }, password: { value: 'demo-only' }, remember: { checked: true } };
const changeLanguage = handlers.get('click').at(-1);
for (const [lang, loginTitle, dashboard, classes, nextLesson, recovery, confirmLesson, role] of [
  ['de', /Beim Lehrkräfteportal anmelden/, /Freigeschaltete Abzeichen/, /Klassenverwaltung/, /Schüler hinzufügen/, /Passwort zurücksetzen/, /Lektion freischalten: 6\?/, 'Lehrkraft'],
  ['es', /Iniciar sesión en el portal docente/, /Insignias desbloqueadas/, /Gestión de clases/, /Añadir estudiante/, /Restablecer contraseña/, /¿Desbloquear la lección n\.º 6\?/, 'Docente'],
]) {
  changeLanguage({ target: { closest: () => ({ dataset: { language: lang } }) } });
  assert.equal(storage.get('rx-language'), lang);
  assert.equal(run('document.documentElement.lang'), lang);
  assert.match(element('#app').innerHTML, loginTitle);
  assert.match(element('#app').innerHTML, new RegExp(`data-language="${lang}" aria-pressed="true"`));
  assert.equal(login.elements.email.value, 'demo@example.com');
  assert.equal(login.elements.password.value, 'demo-only');
  assert.equal(login.elements.remember.checked, true);
  assert.match(run('renderDashboard()'), dashboard);
  assert.match(run('renderClasses()'), classes);
  assert.match(run('renderClass(classes[0])'), nextLesson);
  assert.match(run('renderClass(classes[0])'), /<h1>Викладач<\/h1>/);
  run('profileModal()');
  assert.match(element('#modal').innerHTML, new RegExp(`<option value="Викладач" selected>${role}</option>`));
  run('renderPasswordSetup()');
  assert.match(element('#app').innerHTML, /id="password-form"/);
  run('recover()');
  assert.match(element('#modal').innerHTML, recovery);

}
console.log('Passed: UK/EN/DE/ES screens, dialogs, dictionary coverage, language preference, login draft, and unchanged user content.');
