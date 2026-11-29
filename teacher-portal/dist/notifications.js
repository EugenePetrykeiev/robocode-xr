let notificationCursor = null;
let notificationItems = [];
let notificationUnread = 0;
let notificationBusy = false;
let notificationRevision = 0;

function resetNotifications() {
  notificationCursor = null;
  notificationItems = [];
  notificationUnread = 0;
  notificationBusy = false;
  notificationRevision++;
  document.querySelector('#notification-stack')?.replaceChildren();
}

function notificationText(item) {
  const name = [item.payload.first_name, item.payload.last_name].filter(Boolean).join(' ');
  const action = item.kind === 'student_joined' ? t('увійшов / увійшла в гру') :
    item.kind === 'student_left' ? t('вийшов / вийшла з гри') : t('Нова подія');
  return {name, action, className: item.payload.class_name || ''};
}

function renderNotificationBadge() {
  const bell = document.querySelector('[data-action="notifications"]');
  if (!bell) return;
  bell.style.position = 'relative';
  bell.querySelector('.notification-count')?.remove();
  if (!notificationUnread) return;
  const badge = document.createElement('span');
  badge.className = 'notification-count';
  badge.textContent = notificationUnread > 99 ? '99+' : notificationUnread;
  badge.setAttribute('aria-hidden', 'true');
  bell.append(badge);
}

function dismissNotification(card) {
  if (!card.isConnected || card.classList.contains('leaving')) return;
  card.classList.add('leaving');
  setTimeout(() => card.remove(), 180);
}

function showNotification(item) {
  const stack = document.querySelector('#notification-stack');
  if (!stack) return;
  while (stack.children.length >= 3) stack.firstElementChild.remove();
  const {name, action, className} = notificationText(item);
  const card = document.createElement('article');
  card.className = 'presence-notice ' + (item.kind === 'student_joined' ? 'notice-joined' : 'notice-left');
  card.innerHTML = `<span class="notice-symbol">${icon(item.kind === 'student_joined' ? 'check' : 'logout')}</span>
    <div><strong>${esc(name)}</strong><p>${esc(action)}</p><small>${esc(className)}</small></div>
    <button class="icon notice-dismiss" type="button" aria-label="${esc(t('Закрити'))}">${icon('close')}</button>`;
  card.querySelector('button').onclick = () => dismissNotification(card);
  stack.append(card);
  let timer = setTimeout(() => dismissNotification(card), 6500);
  card.addEventListener('mouseenter', () => clearTimeout(timer));
  card.addEventListener('mouseleave', () => { timer = setTimeout(() => dismissNotification(card), 3000); });
  card.addEventListener('focusin', () => clearTimeout(timer));
  card.addEventListener('focusout', () => { timer = setTimeout(() => dismissNotification(card), 3000); });
}

async function pollNotifications() {
  if (!teacher || notificationBusy || document.hidden) return;
  const owner = teacher.id;
  const revision = notificationRevision;
  const initial = notificationCursor === null;
  notificationBusy = true;
  try {
    let more;
    const incoming = [];
    do {
      const result = await requestTeacherApi('notifications' + (notificationCursor === null ? '' : '?after=' + notificationCursor));
      if (revision !== notificationRevision || teacher?.id !== owner) return;
      const known = new Set(notificationItems.map(item => item.id));
      const fresh = result.items.filter(item => !known.has(item.id));
      notificationItems = [...notificationItems, ...fresh].slice(-100);
      incoming.push(...fresh);
      notificationCursor = result.cursor;
      more = result.has_more;
    } while (more);
    if (!initial) {
      notificationUnread += incoming.length;
      incoming.slice(-3).forEach(showNotification);
    }
    renderNotificationBadge();
  } catch {
    // A temporary notification outage does not interrupt the teacher's work.
  } finally {
    if (revision === notificationRevision) notificationBusy = false;
  }
}

function openNotifications() {
  notificationUnread = 0;
  renderNotificationBadge();
  const items = [...notificationItems].reverse();
  openModal(t('Сповіщення'), items.length ? '<div class="notification-history">' + items.map(item => {
    const {name, action, className} = notificationText(item);
    return `<article class="notification-history-item">
      <strong>${esc(name)}</strong><p>${esc(action)}</p>
      <small>${esc(className)} · ${esc(new Intl.DateTimeFormat(language,{dateStyle:'short',timeStyle:'short'}).format(new Date(item.created_at)))}</small>
    </article>`;
  }).join('') + '</div>' : '<p>' + esc(t('Сповіщень поки немає.')) + '</p>');
}

window.setInterval(() => { if (typeof teacher !== 'undefined') pollNotifications(); }, 4000);
