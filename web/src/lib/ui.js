import { api, ApiError } from './api.js';

/* ---------------------------------------------------------------- formatting */
export const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const money = (amount) => `₹${Number(amount || 0).toLocaleString('en-IN')}`;

export const initials = (name = '') =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || 'WF';

export function fmtDate(iso, withTime = false) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...(withTime ? { hour: 'numeric', minute: '2-digit' } : {}),
  });
}

export function timeAgo(iso) {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '';
  const diff = Math.max(0, Date.now() - then);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return fmtDate(iso);
}

export const titleCase = (value = '') => value.replace(/[_-]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

/* -------------------------------------------------------------------- toasts */
export function toast(message, type = 'ok', ms = 4200) {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const node = document.createElement('div');
  node.className = `toast ${type}`;
  node.textContent = message;
  root.appendChild(node);
  setTimeout(() => {
    node.style.opacity = '0';
    node.style.transform = 'translateY(8px)';
    setTimeout(() => node.remove(), 260);
  }, ms);
}

export const toastError = (err) => toast(err instanceof ApiError ? err.message : err?.message || 'Something went wrong.', 'error');

/* -------------------------------------------------------------------- modals */
export function openModal({ title, body, footer = '', wide = false, onMount }) {
  const root = document.getElementById('modal-root');
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal" role="dialog" aria-modal="true" style="${wide ? 'width:min(820px,100%)' : ''}">
      <div class="modal-head">
        <h3>${esc(title)}</h3>
        <button class="btn btn-ghost btn-sm" data-close aria-label="Close">✕</button>
      </div>
      <div class="modal-body">${body}</div>
      ${footer ? `<div class="modal-foot row" style="margin-top:18px;justify-content:flex-end">${footer}</div>` : ''}
    </div>`;
  root.appendChild(backdrop);
  const close = () => backdrop.remove();
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop || event.target.closest('[data-close]')) close();
  });
  const onKey = (event) => {
    if (event.key === 'Escape') {
      close();
      document.removeEventListener('keydown', onKey);
    }
  };
  document.addEventListener('keydown', onKey);
  onMount?.(backdrop, close);
  return { close, root: backdrop };
}

export function confirmDialog({ title, body, confirmText = 'Confirm', danger = false }) {
  return new Promise((resolve) => {
    let settled = false;
    const { close } = openModal({
      title,
      body: `<p class="muted">${esc(body)}</p>`,
      footer: `<button class="btn btn-ghost" data-cancel>Cancel</button>
               <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-confirm>${esc(confirmText)}</button>`,
      onMount(backdrop) {
        backdrop.querySelector('[data-cancel]').addEventListener('click', () => {
          settled = true;
          close();
          resolve(false);
        });
        backdrop.querySelector('[data-confirm]').addEventListener('click', () => {
          settled = true;
          close();
          resolve(true);
        });
        backdrop.addEventListener('click', (event) => {
          if (event.target === backdrop && !settled) resolve(false);
        });
      },
    });
  });
}

/* ------------------------------------------------------------------ fragments */
export function emptyState({ icon = '🔎', title, body = '', action = '' }) {
  return `<div class="empty">
    <div class="empty-icon">${icon}</div>
    <h3>${esc(title)}</h3>
    ${body ? `<p>${esc(body)}</p>` : ''}
    ${action}
  </div>`;
}

export const skeletons = (count = 6) =>
  `<div class="grid grid-3">${Array.from({ length: count }, () => '<div class="skeleton skeleton-card"></div>').join('')}</div>`;

export function statusBadge(status) {
  const map = {
    approved: ['badge-ok', 'Approved'],
    pending: ['badge-warn', 'Pending review'],
    rejected: ['badge-danger', 'Rejected'],
    verified: ['badge-ok', 'Verified'],
    submitted: ['badge-warn', 'Awaiting verification'],
    unpaid: ['badge', 'Not paid'],
    paid: ['badge-ok', 'Paid'],
    active: ['badge-ok', 'Active'],
    inactive: ['badge', 'Inactive'],
    open: ['badge-warn', 'Open'],
    resolved: ['badge-ok', 'Resolved'],
    new: ['badge-info', 'New'],
    responded: ['badge-ok', 'Responded'],
    closed: ['badge', 'Closed'],
  };
  const [cls, label] = map[status] || ['badge', titleCase(String(status || '—'))];
  return `<span class="badge ${cls}">${esc(label)}</span>`;
}

function mediaMarkup(profile, extraClass = '') {
  if (profile.profile_image) {
    return `<img src="${esc(profile.profile_image)}" alt="${esc(profile.full_name)}" loading="lazy" class="${extraClass}" />`;
  }
  return `<div class="avatar ${extraClass}" style="width:100%;height:100%;border-radius:0;font-size:2rem">${esc(initials(profile.full_name))}</div>`;
}

export function proCard(profile, { favorited = false, showFav = true } = {}) {
  const services = (profile.services || []).slice(0, 3);
  return `<article class="pro-card">
    <a class="pro-card-media" href="/p/${esc(profile.id)}" data-link>
      ${mediaMarkup(profile)}
      ${profile.is_verified ? '<span class="badge badge-verified">✓ Verified</span>' : `<span class="badge">${esc(profile.service_category || 'Professional')}</span>`}
      ${
        showFav
          ? `<button class="fav ${favorited ? 'on' : ''}" data-fav="${esc(profile.id)}" aria-label="${favorited ? 'Remove from saved' : 'Save professional'}">${favorited ? '♥' : '♡'}</button>`
          : ''
      }
    </a>
    <div class="pro-card-body">
      <div class="pro-card-cat">${esc(profile.service_category || profile.profession || 'Professional')}</div>
      <h3><a href="/p/${esc(profile.id)}" data-link style="color:inherit">${esc(profile.business_name || profile.full_name)}</a></h3>
      ${profile.business_name ? `<div class="small muted">${esc(profile.full_name)}</div>` : ''}
      <div class="pro-card-services">${services.map((s) => `<span class="chip">${esc(s)}</span>`).join('')}</div>
      <div class="pro-card-meta">
        <span>📍 ${esc([profile.city, profile.state].filter(Boolean).join(', ') || 'India')}</span>
        <span>· ${Number(profile.experience || 0)} yrs exp</span>
      </div>
    </div>
    <div class="pro-card-actions">
      <button class="btn btn-ghost btn-sm" data-contact="${esc(profile.id)}">Contact</button>
      <a class="btn btn-primary btn-sm" href="/p/${esc(profile.id)}" data-link>View profile</a>
    </div>
  </article>`;
}

export function proRow(profile, { favorited = false, reason = '' } = {}) {
  return `<article class="result-row">
    <a class="thumb" href="/p/${esc(profile.id)}" data-link>${mediaMarkup(profile)}</a>
    <div class="result-body">
      ${reason ? `<div class="match-reason">${esc(reason)}</div>` : ''}
      <h3><a href="/p/${esc(profile.id)}" data-link>${esc(profile.business_name || profile.full_name)}</a>
        ${profile.is_verified ? '<span class="badge badge-verified">✓ Verified</span>' : ''}</h3>
      <div class="small muted">${esc(profile.full_name)} · ${esc(profile.service_category || profile.profession || '')}</div>
      <div class="pro-card-services" style="margin:8px 0">${(profile.services || [])
        .slice(0, 4)
        .map((s) => `<span class="chip">${esc(s)}</span>`)
        .join('')}</div>
      <div class="pro-card-meta">
        <span>📍 ${esc([profile.locality, profile.city, profile.state].filter(Boolean).join(', ') || 'India')}</span>
        <span>· ${Number(profile.experience || 0)} yrs experience</span>
        ${profile.payment_status === 'paid' ? '<span>· <span class="badge badge-ok">Paid member</span></span>' : ''}
      </div>
    </div>
    <div class="result-actions">
      <button class="btn btn-ghost btn-sm" data-contact="${esc(profile.id)}">Contact</button>
      <button class="btn btn-ghost btn-sm" data-fav="${esc(profile.id)}" aria-label="Save">${favorited ? '♥ Saved' : '♡ Save'}</button>
      <a class="btn btn-primary btn-sm" href="/p/${esc(profile.id)}" data-link>View profile</a>
    </div>
  </article>`;
}

/* ------------------------------------------------------- contact + favourites */
export async function openContact(profile) {
  let contact;
  try {
    contact = await api.get(`/professionals/${profile.id}/contact`);
  } catch (err) {
    if (err.status === 401) {
      toast('Sign in to see contact details.', 'error');
      location.assign('/login?next=' + encodeURIComponent(`/p/${profile.id}`));
      return;
    }
    toastError(err);
    return;
  }
  const name = esc(profile.business_name || profile.full_name);
  openModal({
    title: `Contact ${name}`,
    body: `
      <p class="muted small">Contact details are shared only with signed-in customers and every request is logged for the professional.</p>
      <div class="col" style="gap:10px;margin-top:14px">
        <a class="btn btn-primary btn-block" href="tel:${esc(contact.mobile)}">📞 Call ${esc(contact.mobile)}</a>
        <a class="btn btn-success btn-block" target="_blank" rel="noopener" href="https://wa.me/${esc(String(contact.whatsapp).replace(/\D/g, ''))}?text=${encodeURIComponent(
          `Hello ${profile.business_name || profile.full_name}, I found you on Work FinDoFy and would like to discuss a requirement.`,
        )}">💬 WhatsApp</a>
        <button class="btn btn-ghost btn-block" data-inquiry="${esc(profile.id)}">✉️ Send an inquiry instead</button>
      </div>`,
    onMount(backdrop, close) {
      backdrop.querySelector('[data-inquiry]')?.addEventListener('click', () => {
        close();
        openInquiry(profile);
      });
    },
  });
}

export function openInquiry(profile) {
  openModal({
    title: `Send an inquiry`,
    body: `<form id="inquiry-form" novalidate>
      <p class="muted small">Your inquiry goes straight to ${esc(profile.business_name || profile.full_name)}.</p>
      <div class="field"><label for="inq-name">Your name</label><input class="input" id="inq-name" name="name" required /></div>
      <div class="field"><label for="inq-mobile">Mobile number</label><input class="input" id="inq-mobile" name="mobile" inputmode="tel" required placeholder="10-digit mobile" /></div>
      <div class="field"><label for="inq-message">What do you need?</label><textarea class="textarea" id="inq-message" name="message" required placeholder="Describe the work, quantity and timeline"></textarea></div>
      <div class="alert alert-danger" data-error hidden></div>
      <button class="btn btn-primary btn-block" type="submit">Send inquiry</button>
    </form>`,
    onMount(backdrop, close) {
      const form = backdrop.querySelector('#inquiry-form');
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const errorBox = form.querySelector('[data-error]');
        const button = form.querySelector('button[type=submit]');
        button.disabled = true;
        button.innerHTML = '<span class="spinner"></span> Sending…';
        try {
          const payload = Object.fromEntries(new FormData(form));
          await api.post('/inquiries', { professionalId: profile.id, type: 'inquiry', ...payload });
          close();
          toast('Inquiry sent — the professional has been notified.');
        } catch (err) {
          errorBox.hidden = false;
          errorBox.textContent = err.message;
          button.disabled = false;
          button.textContent = 'Send inquiry';
        }
      });
    },
  });
}

export async function toggleFavorite(id, button) {
  const isOn = button?.classList.contains('on') || button?.textContent.includes('♥');
  try {
    if (isOn) await api.del(`/favorites/${id}`);
    else await api.post('/favorites', { professionalId: id });
    if (button) {
      button.classList.toggle('on', !isOn);
      if (button.classList.contains('fav')) button.textContent = !isOn ? '♥' : '♡';
      else button.textContent = !isOn ? '♥ Saved' : '♡ Save';
    }
    toast(!isOn ? 'Saved to your favourites.' : 'Removed from favourites.');
  } catch (err) {
    if (err.status === 401) {
      toast('Sign in to save professionals.', 'error');
      return;
    }
    toastError(err);
  }
}

/** Delegated handlers every page gets for free (contact / favourites). */
export function wireCardActions(root, profilesById = {}) {
  root.addEventListener('click', (event) => {
    const contactBtn = event.target.closest('[data-contact]');
    if (contactBtn) {
      const id = contactBtn.dataset.contact;
      const profile = profilesById[id] || { id, full_name: 'this professional' };
      openContact(profile);
      return;
    }
    const favBtn = event.target.closest('[data-fav]');
    if (favBtn) {
      event.preventDefault();
      toggleFavorite(favBtn.dataset.fav, favBtn);
    }
  });
}

/* -------------------------------------------------------------------- forms */
export function readForm(form) {
  return Object.fromEntries(new FormData(form).entries());
}

export function fieldError(form, name, message) {
  const field = form.querySelector(`[name="${name}"]`)?.closest('.field');
  if (!field) return;
  let node = field.querySelector('.field-error');
  if (!node) {
    node = document.createElement('div');
    node.className = 'field-error';
    field.appendChild(node);
  }
  node.textContent = message;
}

export function clearErrors(form) {
  form.querySelectorAll('.field-error').forEach((n) => n.remove());
}

export async function withBusy(button, work, busyLabel = 'Please wait…') {
  const original = button.innerHTML;
  button.disabled = true;
  button.innerHTML = `<span class="spinner"></span> ${esc(busyLabel)}`;
  try {
    return await work();
  } finally {
    button.disabled = false;
    button.innerHTML = original;
  }
}
