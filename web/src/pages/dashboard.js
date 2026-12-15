import { api, uploadImage } from '../lib/api.js';
import { state, refreshSession, loadCategories, isProfessional } from '../lib/state.js';
import {
  esc,
  money,
  fmtDate,
  timeAgo,
  titleCase,
  toast,
  toastError,
  confirmDialog,
  emptyState,
  statusBadge,
  skeletons,
  readForm,
  withBusy,
  proCard,
  wireCardActions,
  toggleFavorite,
  fieldError,
  clearErrors,
  initials,
} from '../lib/ui.js';

/* ------------------------------------------------------------------ helpers */

/** Accepts either a bare array or a wrapper like `{ payments: [...] }`. */
const listOf = (data, ...keys) => {
  if (Array.isArray(data)) return data;
  for (const key of keys) if (Array.isArray(data?.[key])) return data[key];
  return [];
};

/** First non-empty value among candidate keys (API shapes vary in casing). */
const pick = (source, ...keys) => {
  for (const key of keys) {
    const value = source?.[key];
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return '';
};

const toList = (value) =>
  Array.isArray(value)
    ? value.filter(Boolean)
    : String(value || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

/** `/pro/me` may return the profile directly or wrapped in `.professional`. */
function normalizePro(data) {
  if (!data) return {};
  if (data.professional && typeof data.professional === 'object' && !data.full_name) {
    return {
      ...data.professional,
      completeness: data.completeness ?? data.professional.completeness ?? 0,
    };
  }
  return data;
}

const alertBox = (type, html) => `<div class="alert alert-${type}">${html}</div>`;

const errorBox = (err) =>
  alertBox('danger', `<strong>Couldn't load this page.</strong> ${esc(err?.message || 'Please try again in a moment.')}`);

const statCard = (label, value, sub = '') =>
  `<div class="stat"><div class="stat-label">${esc(label)}</div><div class="stat-value">${esc(
    String(value === '' || value === undefined || value === null ? 0 : value),
  )}</div>${sub ? `<div class="stat-sub">${esc(sub)}</div>` : ''}</div>`;

const section = (title, body, head = '') =>
  `<div class="card"><div class="card-head"><h3>${esc(title)}</h3>${head}</div>${body}</div>`;

const rowLine = (label, valueHtml) =>
  `<div style="display:flex;justify-content:space-between;align-items:center;gap:14px;padding:9px 0;border-bottom:1px dashed var(--line);font-size:0.92rem">
    <span class="muted">${esc(label)}</span><span style="font-weight:650;text-align:right">${valueHtml}</span>
  </div>`;

const when = (iso) => timeAgo(iso) || fmtDate(iso);

const waLink = (mobile, text) =>
  `https://wa.me/${String(mobile).replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;

const pageRoot = (view) => view.querySelector('#dash-page') || view;

/* ------------------------------------------------------------ form builders */

function inputField(name, label, value = '', { type = 'text', placeholder = '', hint = '', full = false, min } = {}) {
  return `<div class="field${full ? ' full' : ''}">
    <label for="f-${esc(name)}">${esc(label)}</label>
    <input class="input" id="f-${esc(name)}" name="${esc(name)}" type="${type}" value="${esc(value)}"
      ${type === 'number' ? `min="${min ?? 0}" step="1"` : ''} placeholder="${esc(placeholder)}" />
    ${hint ? `<div class="hint">${esc(hint)}</div>` : ''}
  </div>`;
}

function areaField(name, label, value = '', { placeholder = '', hint = '', full = false, minHeight = 0 } = {}) {
  return `<div class="field${full ? ' full' : ''}">
    <label for="f-${esc(name)}">${esc(label)}</label>
    <textarea class="textarea" id="f-${esc(name)}" name="${esc(name)}" placeholder="${esc(placeholder)}"
      ${minHeight ? `style="min-height:${minHeight}px"` : ''}>${esc(value)}</textarea>
    ${hint ? `<div class="hint">${esc(hint)}</div>` : ''}
  </div>`;
}

/* --------------------------------------------------------------- dashboard shell */

const PRO_NAV = [
  ['📊', 'Overview', '/dashboard'],
  ['👤', 'My profile', '/dashboard/profile'],
  ['✉️', 'Inquiries', '/dashboard/inquiries'],
  ['💳', 'Payments', '/dashboard/payments'],
  ['🛡️', 'Verification', '/dashboard/verification'],
  ['🔔', 'Notifications', '/dashboard/notifications'],
  ['♥', 'Saved', '/dashboard/favorites'],
  ['⚙️', 'Settings', '/dashboard/settings'],
];

const CUSTOMER_NAV = [
  ['📊', 'Overview', '/dashboard'],
  ['♥', 'Saved professionals', '/dashboard/favorites'],
  ['🕘', 'Recent searches', '/dashboard/history'],
  ['🔔', 'Notifications', '/dashboard/notifications'],
  ['⚙️', 'Settings', '/dashboard/settings'],
];

function navLink([icon, label, href], activeKey) {
  const unread = href === '/dashboard/notifications' && state.unread ? `<span class="badge badge-danger" style="margin-left:auto">${Number(state.unread)}</span>` : '';
  return `<a href="${href}" data-link data-nav="${href}" class="${href === activeKey ? 'on' : ''}">${icon} ${label}${unread}</a>`;
}

function shell(ctx, activeKey, title, bodyHtml, subtitle = '') {
  const nav = isProfessional() ? PRO_NAV : CUSTOMER_NAV;
  return `<div class="container"><div class="dash" id="dash-page">
    <aside class="dash-nav">${nav.map((item) => navLink(item, activeKey)).join('')}</aside>
    <div class="dash-main">
      <div class="dash-title">
        <div>
          <h1>${esc(title)}</h1>
          ${subtitle ? `<p class="muted" style="margin:6px 0 0">${esc(subtitle)}</p>` : ''}
        </div>
        <div class="small muted">${esc(state.user?.full_name || '')} · ${esc(titleCase(state.user?.role || 'member'))}</div>
      </div>
      ${bodyHtml}
    </div>
  </div></div>`;
}

/* ------------------------------------------------------------- inquiry tables */

function inquiryTable(rows, { withActions = true } = {}) {
  const body = rows
    .map((row) => {
      const id = pick(row, 'id', '_id');
      const name = pick(row, 'name', 'customer_name', 'customerName');
      const mobile = pick(row, 'mobile', 'customer_mobile', 'customerMobile', 'from_mobile');
      const type = pick(row, 'type', 'inquiry_type') || 'inquiry';
      const status = pick(row, 'status') || 'new';
      const at = pick(row, 'created_at', 'createdAt', 'received_at');
      return `<tr>
        <td>${esc(name || '—')}</td>
        <td class="small">${esc(mobile || '—')}</td>
        <td>${type === 'contact_request' ? '<span class="badge badge-info">Contact request</span>' : '<span class="badge">Inquiry</span>'}</td>
        <td class="small muted" style="max-width:260px">${esc(pick(row, 'message') || '—')}</td>
        <td data-status="${esc(id)}">${statusBadge(status)}</td>
        <td class="small muted">${esc(when(at))}</td>
        ${withActions ? `<td class="actions">
          ${status === 'new' || status === 'open' ? `<button class="btn btn-ghost btn-sm" data-respond="${esc(id)}">Mark responded</button>` : ''}
          ${mobile ? `<a class="btn btn-success btn-sm" target="_blank" rel="noopener" href="${waLink(mobile, `Hello ${name || 'there'}, thanks for reaching out to me on Work FinDoFy regarding your requirement.`)}">WhatsApp</a>` : ''}
        </td>` : ''}
      </tr>`;
    })
    .join('');
  return `<div class="table-wrap"><table class="table">
    <thead><tr><th>Customer</th><th>Mobile</th><th>Type</th><th>Message</th><th>Status</th><th>Received</th>${
      withActions ? '<th></th>' : ''
    }</tr></thead>
    <tbody>${body}</tbody>
  </table></div>`;
}

function sentTable(rows) {
  const body = rows
    .map((row) => {
      const pid = pick(row, 'professional_id', 'professionalId', 'professional');
      const name = pick(row, 'professional_name', 'business_name', 'pro_name', 'name');
      const type = pick(row, 'type') || 'inquiry';
      const status = pick(row, 'status') || 'new';
      const at = pick(row, 'created_at', 'createdAt', 'sent_at');
      return `<tr>
        <td>${pid ? `<a href="/p/${esc(pid)}" data-link>${esc(name || 'View professional')}</a>` : esc(name || '—')}</td>
        <td>${type === 'contact_request' ? '<span class="badge badge-info">Contact request</span>' : '<span class="badge">Inquiry</span>'}</td>
        <td class="small muted" style="max-width:280px">${esc(pick(row, 'message') || '—')}</td>
        <td>${statusBadge(status)}</td>
        <td class="small muted">${esc(when(at))}</td>
      </tr>`;
    })
    .join('');
  return `<div class="table-wrap"><table class="table">
    <thead><tr><th>Professional</th><th>Type</th><th>Your message</th><th>Status</th><th>Sent</th></tr></thead>
    <tbody>${body}</tbody>
  </table></div>`;
}

/** Wires the "Mark responded" buttons of a rendered inquiry table. */
function wireRespond(root) {
  root.querySelectorAll('[data-respond]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await withBusy(btn, () => api.patch(`/inquiries/${btn.dataset.respond}`, { status: 'responded' }));
        const cell = root.querySelector(`[data-status="${btn.dataset.respond}"]`);
        if (cell) cell.innerHTML = statusBadge('responded');
        const done = document.createElement('span');
        done.className = 'badge badge-ok';
        done.textContent = '✓ Responded';
        btn.replaceWith(done);
        toast('Inquiry marked as responded.');
      } catch (err) {
        toastError(err);
      }
    });
  });
}

/* ------------------------------------------------------------------ overview */

export async function renderOverview(ctx) {
  return isProfessional() ? proOverview(ctx) : customerOverview(ctx);
}

async function proOverview(ctx) {
  let stats;
  let pro;
  let inquiries;
  try {
    [stats, pro, inquiries] = await Promise.all([
      api.get('/pro/stats'),
      api.get('/pro/me').then(normalizePro),
      api.get('/inquiries/received').then((d) => listOf(d, 'inquiries', 'results', 'items')),
    ]);
  } catch (err) {
    return { title: 'Dashboard', html: shell(ctx, '/dashboard', 'Dashboard', errorBox(err)) };
  }

  const approval = pick(stats, 'approvalStatus', 'approval_status') || pro.approval_status || 'pending';
  const payment = pick(stats, 'paymentStatus', 'payment_status') || pro.payment_status || 'unpaid';
  const completeness = Math.max(0, Math.min(100, Number(pick(pro, 'completeness') ?? pick(stats, 'completeness') ?? 0)));
  const planRaw = stats.plan ?? pro.plan;
  const planName =
    planRaw && typeof planRaw === 'object' ? pick(planRaw, 'name', 'title') : planRaw || pick(pro, 'plan_name', 'planName');
  const planExpiry =
    pick(pro, 'plan_expires_at', 'planExpiresAt', 'plan_expiry') ||
    (planRaw && typeof planRaw === 'object' ? pick(planRaw, 'expires_at', 'expiresAt', 'valid_until') : '');

  let alerts = '';
  if (approval === 'pending')
    alerts += alertBox(
      'warn',
      '⏳ <strong>Under review.</strong> Your profile is awaiting admin review — it will appear in search results once approved. Keep filling it in meanwhile.',
    );
  if (approval === 'rejected')
    alerts += alertBox(
      'danger',
      `🚫 <strong>Profile rejected.</strong> ${esc(
        pick(pro, 'rejection_reason', 'reason', 'review_note') || 'The reviewing admin left no reason.',
      )} <a href="/dashboard/profile" data-link>Edit your profile</a> to fix the issue and it will be reviewed again.`,
    );
  if (payment !== 'paid')
    alerts += alertBox(
      'info',
      '💳 <strong>No active plan yet.</strong> Your profile appears in search once an admin approves it; a paid plan adds the verified badge and priority placement. <a href="/dashboard/payments" data-link>Choose a plan</a>',
    );

  const statGrid = `<div class="stat-grid">
    ${statCard('Profile views', pick(stats, 'views', 'profile_views'), 'Last 30 days')}
    ${statCard('Inquiries', pick(stats, 'inquiries'), 'Messages from customers')}
    ${statCard('Contact requests', pick(stats, 'contactRequests', 'contact_requests'), 'Customers who opened your contact')}
    ${statCard('Search appearances', pick(stats, 'searchAppearances', 'search_appearances'), 'Times you showed in results')}
  </div>`;

  const meter = `<div style="height:8px;border-radius:99px;background:var(--surface-3);overflow:hidden;margin-top:8px">
    <div style="height:100%;width:${completeness}%;background:var(--grad-brand);border-radius:99px"></div>
  </div>`;

  const statusCard = section(
    'Listing status',
    `${rowLine('Approval', statusBadge(approval))}
     ${rowLine('Payment', statusBadge(payment))}
     ${rowLine('Plan', esc(planName || 'No active plan'))}
     ${rowLine('Valid until', planExpiry ? fmtDate(planExpiry) : '—')}
     <div style="padding:12px 0 2px">
       <div class="small muted" style="display:flex;justify-content:space-between;align-items:center">
         <span>Profile completeness</span><strong style="color:var(--ink)">${completeness}%</strong>
       </div>
       ${meter}
     </div>
     <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px">
       <a class="btn btn-ghost btn-sm" href="/dashboard/profile" data-link>Edit profile</a>
       <a class="btn btn-ghost btn-sm" href="/dashboard/verification" data-link>Verification checklist</a>
     </div>`,
  );

  const recent = inquiries.slice(0, 5);
  const inquiriesCard = section(
    'Recent inquiries',
    recent.length
      ? inquiryTable(recent, { withActions: false })
      : emptyState({
          icon: '✉️',
          title: 'No inquiries yet',
          body: 'When customers find you in search and reach out, their messages land here.',
        }),
    '<a class="btn btn-ghost btn-sm" href="/dashboard/inquiries" data-link>View all</a>',
  );

  return {
    title: 'Dashboard',
    html: shell(
      ctx,
      '/dashboard',
      'Dashboard',
      `${alerts}${statGrid}<div class="grid grid-2">${statusCard}${inquiriesCard}</div>`,
      `Welcome back, ${esc((state.user?.full_name || '').split(' ')[0] || 'there')} — here's how your profile is doing.`,
    ),
  };
}

async function customerOverview(ctx) {
  let favorites = [];
  let history = [];
  let sent = [];
  let failures = 0;
  const safe = (promise) => promise.catch(() => { failures += 1; return null; });
  [favorites, history, sent] = await Promise.all([
    safe(api.get('/favorites')).then((d) => listOf(d, 'favorites', 'results', 'professionals')),
    safe(api.get('/search/history')).then((d) => listOf(d, 'history', 'queries', 'searches', 'items')),
    safe(api.get('/inquiries/sent')).then((d) => listOf(d, 'inquiries', 'results', 'items')),
  ]);
  if (failures === 3)
    return {
      title: 'Dashboard',
      html: shell(ctx, '/dashboard', 'Dashboard', errorBox(new Error('Please try again in a moment.'))),
    };

  const statGrid = `<div class="stat-grid">
    ${statCard('Saved professionals', favorites.length, 'Professionals you hearted')}
    ${statCard('Recent searches', history.length, 'Saved for quick access')}
    ${statCard('Inquiries sent', sent.length, 'Professionals you contacted')}
  </div>`;

  const recentFavs = favorites.slice(0, 4);
  const favCard = section(
    'Recently saved',
    recentFavs.length
      ? `<div class="grid grid-2">${recentFavs.map((p) => proCard(p, { favorited: true })).join('')}</div>`
      : emptyState({
          icon: '🤍',
          title: 'Nothing saved yet',
          body: 'Tap the heart on any professional card to keep them handy here.',
          action: '<a class="btn btn-primary btn-sm" href="/search" data-link>Find professionals</a>',
        }),
    '<a class="btn btn-ghost btn-sm" href="/dashboard/favorites" data-link>View all</a>',
  );

  const chips = history
    .slice(0, 8)
    .map((item) => {
      if (item === null || item === undefined) return '';
      if (typeof item === 'string')
        return `<a class="chip" href="/search?q=${encodeURIComponent(item)}" data-link>🔍 ${esc(item)}</a>`;
      const q = pick(item, 'query', 'q', 'term', 'text');
      if (!q) return '';
      const at = pick(item, 'created_at', 'createdAt', 'searched_at', 'time');
      return `<a class="chip" href="/search?q=${encodeURIComponent(q)}" data-link>🔍 ${esc(q)}${
        at ? ` <span class="small muted">· ${esc(when(at))}</span>` : ''
      }</a>`;
    })
    .filter(Boolean);
  const searchCard = section(
    'Recent searches',
    chips.length
      ? `<div class="pro-card-services" style="gap:8px">${chips.join('')}</div>`
      : emptyState({
          icon: '🕘',
          title: 'No recent searches',
          body: 'Your searches show up here so you can jump back in with one tap.',
          action: '<a class="btn btn-primary btn-sm" href="/search" data-link>Start searching</a>',
        }),
    '<a class="btn btn-ghost btn-sm" href="/dashboard/history" data-link>View all</a>',
  );

  const recentSent = sent.slice(0, 4);
  const sentCard = section(
    'Your recent inquiries',
    recentSent.length
      ? sentTable(recentSent)
      : emptyState({
          icon: '💬',
          title: 'No inquiries yet',
          body: 'Contact or message professionals from their profile page — your conversations stay listed here.',
        }),
    '<a class="btn btn-ghost btn-sm" href="/dashboard/inquiries" data-link>View all</a>',
  );

  return {
    title: 'Dashboard',
    html: shell(
      ctx,
      '/dashboard',
      'Dashboard',
      `${statGrid}${favCard}<div class="grid grid-2">${searchCard}${sentCard}</div>`,
      `Welcome back, ${esc((state.user?.full_name || '').split(' ')[0] || 'there')} — pick up where you left off.`,
    ),
    after(view) {
      const root = pageRoot(view);
      const mapById = {};
      favorites.forEach((p) => {
        if (p?.id) mapById[p.id] = p;
      });
      root.addEventListener('click', (event) => {
        const favBtn = event.target.closest('[data-fav]');
        if (!favBtn) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        toggleFavorite(favBtn.dataset.fav, favBtn);
      });
      wireCardActions(root, mapById);
    },
  };
}

/* ------------------------------------------------------------------- profile */

export async function renderProfile(ctx) {
  if (!isProfessional())
    return {
      title: 'My profile',
      html: shell(
        ctx,
        '/dashboard/profile',
        'My profile',
        emptyState({
          icon: '👤',
          title: 'This area is for professionals',
          body: 'Only professional accounts have a public profile to edit.',
          action: '<a class="btn btn-primary" href="/search" data-link>Browse professionals</a>',
        }),
      ),
    };

  let pro;
  let categories;
  try {
    [pro, categories] = await Promise.all([api.get('/pro/me').then(normalizePro), loadCategories()]);
  } catch (err) {
    return { title: 'My profile', html: shell(ctx, '/dashboard/profile', 'My profile', errorBox(err)) };
  }

  const completeness = Math.max(0, Math.min(100, Number(pick(pro, 'completeness') ?? 0)));
  const badges = `${statusBadge(pick(pro, 'approval_status') || 'pending')} ${statusBadge(
    pick(pro, 'payment_status') || 'unpaid',
  )} <span class="small muted">Profile completeness: ${completeness}%</span>`;

  const catNames = categories.map((c) => c.name || c.label).filter(Boolean);
  if (pro.service_category && !catNames.includes(pro.service_category)) catNames.push(pro.service_category);
  const catOptions =
    '<option value="">Choose a category…</option>' +
    catNames.map((n) => `<option value="${esc(n)}"${n === pro.service_category ? ' selected' : ''}>${esc(n)}</option>`).join('');

  const form = `<form id="pro-form" novalidate>
    <div class="form-grid">
      ${inputField('full_name', 'Full name', pick(pro, 'full_name'), { placeholder: 'Your name' })}
      ${inputField('business_name', 'Business name', pick(pro, 'business_name'), { placeholder: 'How customers see you' })}
      ${inputField('mobile_number', 'Mobile number', pick(pro, 'mobile_number'), { placeholder: '10-digit mobile' })}
      ${inputField('profession', 'Profession / title', pick(pro, 'profession'), { placeholder: 'e.g. Licensed electrician' })}
      <div class="field">
        <label for="f-service_category">Service category</label>
        <select class="select" id="f-service_category" name="service_category">${catOptions}</select>
      </div>
      ${inputField('experience', 'Experience (years)', pick(pro, 'experience'), { type: 'number', min: 0 })}
      ${inputField('services', 'Services offered', toList(pick(pro, 'services')).join(', '), {
        full: true,
        hint: 'Comma separated — e.g. wiring, fan installation, switchboard repair',
      })}
      ${inputField('skills', 'Skills', toList(pick(pro, 'skills')).join(', '), {
        full: true,
        hint: 'Comma separated — e.g. house wiring, inverter setup, troubleshooting',
      })}
      ${areaField('description', 'Description', pick(pro, 'description'), {
        full: true,
        placeholder: 'Describe your work, experience and what makes you reliable (minimum 40 characters)',
      })}
      ${inputField('state', 'State', pick(pro, 'state'))}
      ${inputField('district', 'District', pick(pro, 'district'))}
      ${inputField('city', 'City', pick(pro, 'city'))}
      ${inputField('locality', 'Locality', pick(pro, 'locality'))}
      ${areaField('full_address', 'Full address', pick(pro, 'full_address'), { full: true, minHeight: 78 })}
      ${inputField('service_areas', 'Service areas', toList(pick(pro, 'service_areas')).join(', '), {
        full: true,
        hint: 'Comma separated localities you are willing to travel to',
      })}
    </div>
    <div class="alert alert-danger" data-form-error hidden></div>
    <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap">
      <button class="btn btn-primary" type="submit">Save profile</button>
      <span class="small muted">${
        pick(pro, 'approval_status') === 'approved'
          ? 'Your profile is live — edits are re-published immediately.'
          : 'Saving updates your profile and queues it for review.'
      }</span>
    </div>
  </form>`;

  const photoCard = section(
    'Profile photo',
    `<div style="display:flex;gap:16px;align-items:center">
      <div style="width:88px;height:88px;border-radius:50%;overflow:hidden;flex-shrink:0;background:var(--grad-brand-soft);display:grid;place-items:center" id="photo-preview">
        ${pro.profile_image
          ? `<img src="${esc(pro.profile_image)}" alt="Profile photo" style="width:100%;height:100%;object-fit:cover" />`
          : `<div class="avatar avatar-lg">${esc(initials(pick(pro, 'full_name') || state.user?.full_name))}</div>`}
      </div>
      <div style="display:grid;gap:8px">
        <input type="file" id="photo-input" accept="image/*" hidden />
        <button type="button" class="btn btn-ghost btn-sm" id="photo-btn">Upload new photo</button>
        ${pro.profile_image ? '<button type="button" class="btn btn-ghost btn-sm" id="photo-remove">Remove photo</button>' : ''}
        <span class="small muted">Images only, up to 5&nbsp;MB.</span>
      </div>
    </div>`,
  );

  const galleryCard = section(
    'Work gallery',
    `<p class="small muted" style="margin-top:0">Add up to 10 photos of your best work — these appear on your public profile.</p>
     <div id="gallery-grid" class="gallery" style="margin-bottom:12px"></div>
     <input type="file" id="gallery-input" accept="image/*" multiple hidden />
     <div style="display:flex;gap:10px;align-items:center">
       <button type="button" class="btn btn-ghost btn-sm" id="gallery-add">+ Add photos</button>
       <span class="small muted" id="gallery-count"></span>
     </div>`,
  );

  return {
    title: 'My profile',
    html: shell(
      ctx,
      '/dashboard/profile',
      'My profile',
      `<div class="grid grid-2">${photoCard}${galleryCard}</div>${section('Profile details', form, badges)}`,
      'Everything here is what customers see in search results.',
    ),
    after: profileAfter(pro),
  };
}

function profileAfter(pro) {
  return (view) => {
    const root = pageRoot(view);
    const form = root.querySelector('#pro-form');
    let gallery = toList(pick(pro, 'gallery_images', 'gallery'));
    let photoUrl = pick(pro, 'profile_image', 'photo');

    /* ---- profile photo ---- */
    const previewBox = root.querySelector('#photo-preview');
    const renderPreview = () => {
      previewBox.innerHTML = photoUrl
        ? `<img src="${esc(photoUrl)}" alt="Profile photo" style="width:100%;height:100%;object-fit:cover" />`
        : `<div class="avatar avatar-lg">${esc(initials(form.elements.full_name.value))}</div>`;
    };
    const photoInput = root.querySelector('#photo-input');
    root.querySelector('#photo-btn').addEventListener('click', () => photoInput.click());
    photoInput.addEventListener('change', async () => {
      const file = photoInput.files?.[0];
      photoInput.value = '';
      if (!file) return;
      try {
        const data = await uploadImage(file);
        photoUrl = data.url || '';
        renderPreview();
        toast('Photo uploaded — remember to save your profile.');
      } catch (err) {
        toastError(err);
      }
    });
    const photoRemove = root.querySelector('#photo-remove');
    if (photoRemove)
      photoRemove.addEventListener('click', () => {
        photoUrl = '';
        renderPreview();
      });

    /* ---- work gallery ---- */
    const galleryGrid = root.querySelector('#gallery-grid');
    const galleryCount = root.querySelector('#gallery-count');
    const galleryAdd = root.querySelector('#gallery-add');
    const galleryInput = root.querySelector('#gallery-input');
    const renderGallery = () => {
      galleryCount.textContent = `${gallery.length}/10 photos`;
      galleryAdd.disabled = gallery.length >= 10;
      galleryGrid.innerHTML = gallery
        .map(
          (url, idx) => `<div style="position:relative;aspect-ratio:4/3;border-radius:var(--radius-sm);overflow:hidden;background:var(--surface-3)">
            <img src="${esc(url)}" alt="Work photo ${idx + 1}" style="width:100%;height:100%;object-fit:cover" />
            <button type="button" data-gallery-remove="${idx}" aria-label="Remove photo" title="Remove photo"
              style="position:absolute;top:6px;right:6px;width:26px;height:26px;border:none;border-radius:50%;background:rgba(12,9,22,0.65);color:#fff;cursor:pointer;font-size:0.8rem">✕</button>
          </div>`,
        )
        .join('');
    };
    renderGallery();
    galleryAdd.addEventListener('click', () => galleryInput.click());
    galleryInput.addEventListener('change', async () => {
      const files = Array.from(galleryInput.files || []);
      galleryInput.value = '';
      if (!files.length) return;
      const room = 10 - gallery.length;
      if (files.length > room) toast(`You can add ${room} more photo${room === 1 ? '' : 's'} — the gallery holds 10.`, 'error');
      for (const file of files.slice(0, room)) {
        try {
          const data = await uploadImage(file);
          if (data.url) gallery.push(data.url);
        } catch (err) {
          toastError(err);
        }
      }
      renderGallery();
      if (gallery.length) toast('Gallery updated — remember to save your profile.');
    });
    galleryGrid.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-gallery-remove]');
      if (!btn) return;
      gallery.splice(Number(btn.dataset.galleryRemove), 1);
      renderGallery();
    });

    /* ---- submit ---- */
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      clearErrors(form);
      const formError = form.querySelector('[data-form-error]');
      formError.hidden = true;
      const data = readForm(form);
      const services = toList(data.services);
      const errors = [];
      if (!String(data.full_name || '').trim()) errors.push(['full_name', 'Your full name is required.']);
      if (!String(data.business_name || '').trim()) errors.push(['business_name', 'A business name is required.']);
      if (!String(data.profession || '').trim()) errors.push(['profession', 'Your profession is required.']);
      if (!data.service_category) errors.push(['service_category', 'Choose a service category.']);
      if (!services.length) errors.push(['services', 'Add at least one service you offer.']);
      if (String(data.description || '').trim().length < 40)
        errors.push(['description', 'Write at least 40 characters describing your work.']);
      if (String(data.experience ?? '') === '' || Number.isNaN(Number(data.experience)))
        errors.push(['experience', 'Years of experience is required.']);
      if (!String(data.state || '').trim()) errors.push(['state', 'State is required.']);
      if (!String(data.city || '').trim()) errors.push(['city', 'City is required.']);
      if (errors.length) {
        errors.forEach(([name, message]) => fieldError(form, name, message));
        formError.hidden = false;
        formError.textContent = 'Please fix the highlighted fields and save again.';
        return;
      }

      const payload = {
        full_name: data.full_name.trim(),
        business_name: data.business_name.trim(),
        mobile_number: String(data.mobile_number || '').trim(),
        profession: data.profession.trim(),
        service_category: data.service_category,
        services,
        skills: toList(data.skills),
        description: data.description.trim(),
        experience: Number(data.experience),
        state: data.state.trim(),
        district: String(data.district || '').trim(),
        city: data.city.trim(),
        locality: String(data.locality || '').trim(),
        full_address: String(data.full_address || '').trim(),
        service_areas: toList(data.service_areas),
        profile_image: photoUrl,
        gallery_images: gallery,
      };
      const btn = form.querySelector('button[type=submit]');
      try {
        await withBusy(btn, () => api.put('/pro/me', payload));
        await refreshSession();
        toast(
          pick(pro, 'approval_status') === 'approved'
            ? 'Profile saved — it is approved, so your edits are re-published immediately.'
            : 'Profile saved.',
        );
      } catch (err) {
        formError.hidden = false;
        formError.textContent = err.message;
        toastError(err);
      }
    });
  };
}

/* ----------------------------------------------------------------- inquiries */

export async function renderInquiries(ctx) {
  if (isProfessional()) {
    let rows;
    try {
      rows = listOf(await api.get('/inquiries/received'), 'inquiries', 'results', 'items');
    } catch (err) {
      return { title: 'Inquiries', html: shell(ctx, '/dashboard/inquiries', 'Inquiries', errorBox(err)) };
    }
    return {
      title: 'Inquiries',
      html: shell(
        ctx,
        '/dashboard/inquiries',
        'Inquiries',
        section(
          'Customer inquiries',
          rows.length
            ? inquiryTable(rows)
            : emptyState({
                icon: '✉️',
                title: 'No inquiries yet',
                body: 'When customers find you in search and reach out, their messages and contact requests land here.',
              }),
        ),
        'Every customer who opens your contact details is logged here too.',
      ),
      after(view) {
        wireRespond(pageRoot(view));
      },
    };
  }

  let rows;
  try {
    rows = listOf(await api.get('/inquiries/sent'), 'inquiries', 'results', 'items');
  } catch (err) {
    return { title: 'My inquiries', html: shell(ctx, '/dashboard/inquiries', 'My inquiries', errorBox(err)) };
  }
  return {
    title: 'My inquiries',
    html: shell(
      ctx,
      '/dashboard/inquiries',
      'My inquiries',
      section(
        'Professionals you contacted',
        rows.length
          ? sentTable(rows)
          : emptyState({
              icon: '💬',
              title: 'No inquiries yet',
              body: 'Open any professional profile and use Contact or Send an inquiry — the conversation appears here with its status.',
              action: '<a class="btn btn-primary btn-sm" href="/search" data-link>Find professionals</a>',
            }),
      ),
    ),
  };
}

/* ------------------------------------------------------------------ payments */

export async function renderPayments(ctx) {
  if (!isProfessional())
    return {
      title: 'Payments',
      html: shell(
        ctx,
        '/dashboard/payments',
        'Payments',
        emptyState({
          icon: '💳',
          title: 'Plans are for professionals',
          body: 'Subscription plans and payment history belong to professional accounts.',
          action: '<a class="btn btn-primary" href="/search" data-link>Browse professionals</a>',
        }),
      ),
    };

  let payments;
  let plans;
  try {
    [payments, plans] = await Promise.all([
      api.get('/pro/payments').then((d) => listOf(d, 'payments', 'history', 'items')),
      api.get('/plans').then((d) => listOf(d, 'plans', 'items')),
    ]);
  } catch (err) {
    return { title: 'Payments', html: shell(ctx, '/dashboard/payments', 'Payments & plans', errorBox(err)) };
  }

  const pro = state.professional || {};
  const paymentStatus = pick(pro, 'payment_status') || 'unpaid';
  const planRaw = pro.plan;
  const planName = planRaw && typeof planRaw === 'object' ? pick(planRaw, 'name', 'title') : planRaw || pick(pro, 'plan_name', 'planName');
  const expiry = pick(pro, 'plan_expires_at', 'planExpiresAt', 'plan_expiry');

  const alert =
    paymentStatus !== 'paid'
      ? alertBox(
          'info',
          '💳 <strong>No active plan yet.</strong> Your profile becomes visible in search after admin approval; a paid plan adds the verified badge and priority placement. Pick a plan below, pay via UPI and submit the transaction reference — verification usually completes within a day. <a href="/dashboard/verification" data-link>See your verification checklist</a>',
        )
      : alertBox('ok', '✅ <strong>Payment verified.</strong> Your plan is active — thank you for subscribing.');

  const statusCard = section(
    'Subscription status',
    `${rowLine('Payment status', statusBadge(paymentStatus))}
     ${rowLine('Current plan', esc(planName || 'No active plan'))}
     ${rowLine('Valid until', expiry ? fmtDate(expiry) : '—')}`,
  );

  const historyTable = payments.length
    ? `<div class="table-wrap"><table class="table">
        <thead><tr><th>Date</th><th>Plan</th><th>Amount</th><th>Method</th><th>UTR / reference</th><th>Status</th></tr></thead>
        <tbody>${payments
          .map((p) => {
            const pRaw = p.plan;
            const pName = pRaw && typeof pRaw === 'object' ? pick(pRaw, 'name', 'title') : pRaw || pick(p, 'plan_name', 'planName');
            return `<tr>
              <td class="small">${fmtDate(pick(p, 'created_at', 'createdAt', 'paid_at', 'date'))}</td>
              <td>${esc(pName || '—')}</td>
              <td>${money(pick(p, 'amount'))}</td>
              <td>${esc(titleCase(pick(p, 'method') || '—'))}</td>
              <td class="small muted">${esc(pick(p, 'utr', 'reference', 'utr_number') || '—')}</td>
              <td>${statusBadge(pick(p, 'status') || 'submitted')}</td>
            </tr>`;
          })
          .join('')}</tbody>
      </table></div>`
    : emptyState({
        icon: '🧾',
        title: 'No payments yet',
        body: 'Your subscription payments will appear here once you choose a plan.',
      });

  const planCards = plans.length
    ? `<div class="grid grid-3">${plans
        .map((plan) => {
          const id = pick(plan, 'id', '_id');
          const duration = pick(plan, 'duration_days', 'duration', 'validity');
          const current =
            id && (pick(pro, 'plan_id', 'planId') === id || (planRaw && typeof planRaw === 'object' && pick(planRaw, 'id', '_id') === id));
          return `<div class="card card-hover" style="display:flex;flex-direction:column;gap:12px">
            <div class="card-head" style="margin-bottom:0">
              <h3>${esc(pick(plan, 'name', 'title') || 'Plan')}</h3>
              ${current ? '<span class="badge badge-ok">Current plan</span>' : ''}
            </div>
            <div class="stat-value" style="margin:0">${money(pick(plan, 'price', 'amount'))}<span class="small muted" style="font-size:0.85rem;font-weight:600"> / ${
              duration ? `${esc(String(duration))}${String(duration).match(/day|month|year/i) ? '' : ' days'}` : 'period'
            }</span></div>
            <div class="pro-card-services">${toList(pick(plan, 'features', 'benefits'))
              .map((f) => `<span class="chip">✓ ${esc(f)}</span>`)
              .join('')}</div>
            <a class="btn btn-primary btn-block" href="/checkout/${esc(id)}" data-link style="margin-top:auto">Choose plan</a>
          </div>`;
        })
        .join('')}</div>`
    : emptyState({ icon: '💳', title: 'No plans available', body: 'Plans are being set up — please check back soon.' });

  return {
    title: 'Payments',
    html: shell(
      ctx,
      '/dashboard/payments',
      'Payments & plans',
      `${alert}<div class="grid grid-2">${statusCard}${section('Payment history', historyTable)}</div>${section(
        'Choose a plan',
        planCards,
      )}`,
      'Subscribe to get published in search results.',
    ),
  };
}

/* ------------------------------------------------------------- verification */

export async function renderVerification(ctx) {
  if (!isProfessional())
    return {
      title: 'Verification',
      html: shell(
        ctx,
        '/dashboard/verification',
        'Verification',
        emptyState({
          icon: '🛡️',
          title: 'Verification is for professionals',
          body: 'Profile verification, payments and admin approval apply to professional accounts only.',
          action: '<a class="btn btn-primary" href="/search" data-link>Browse professionals</a>',
        }),
      ),
    };

  let pro;
  try {
    pro = normalizePro(await api.get('/pro/me'));
  } catch (err) {
    return { title: 'Verification', html: shell(ctx, '/dashboard/verification', 'Verification', errorBox(err)) };
  }

  const approval = pick(pro, 'approval_status') || 'pending';
  const payment = pick(pro, 'payment_status') || 'unpaid';
  const completeness = Math.max(0, Math.min(100, Number(pick(pro, 'completeness') ?? 0)));
  const reason = pick(pro, 'rejection_reason', 'reason', 'review_note', 'admin_note');
  const published = pick(pro, 'is_published', 'published');
  const active = pick(pro, 'is_active', 'active');

  const check = (ok, label, note) =>
    `<div style="display:flex;gap:12px;align-items:flex-start;padding:12px 0;border-bottom:1px dashed var(--line)">
      <span style="font-size:1.15rem;line-height:1.2">${ok ? '✅' : '❌'}</span>
      <div style="flex:1">
        <strong style="font-size:0.95rem">${esc(label)}</strong>
        <div class="small muted">${esc(note)}</div>
      </div>
      <span class="badge ${ok ? 'badge-ok' : 'badge-danger'}">${ok ? '✓ Done' : '✗ Pending'}</span>
    </div>`;

  const statusCard = section(
    'Verification status',
    `${rowLine('Admin approval', statusBadge(approval))}
     ${rowLine('Payment', statusBadge(payment))}
     ${rowLine('Published in search', statusBadge(published ? 'active' : 'inactive'))}
     ${rowLine('Profile active', statusBadge(active ? 'active' : 'inactive'))}
     ${
       approval === 'rejected' && reason
         ? `<div class="alert alert-danger" style="margin-top:14px"><strong>Rejection reason:</strong> ${esc(reason)}</div>`
         : ''
     }
     ${
       approval === 'pending'
         ? `<div class="alert alert-warn" style="margin-top:14px">⏳ Your profile is awaiting admin review. You can keep improving it in the meantime.</div>`
         : ''
     }`,
  );

  const checklist = section(
    "What's needed to go live",
    `${check(
      completeness >= 100,
      'Profile complete',
      `Your profile is ${completeness}% complete — fill in every field, add a photo and gallery, then save.`,
    )}
    ${check(
      payment === 'paid',
      'Payment verified',
      payment === 'paid'
        ? 'Your plan payment has been verified by an admin.'
        : 'Subscribe to a plan — an admin verifies the payment before your listing goes live.',
    )}
    ${check(
      approval === 'approved',
      'Admin approval',
      approval === 'approved'
        ? 'An admin has approved your profile.'
        : 'Once your profile and payment check out, an admin gives the final go-ahead.',
    )}
    <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:16px">
      <a class="btn btn-primary" href="/dashboard/profile" data-link>Edit profile</a>
      <a class="btn btn-ghost" href="/dashboard/payments" data-link>Go to payments</a>
    </div>`,
  );

  return {
    title: 'Verification',
    html: shell(
      ctx,
      '/dashboard/verification',
      'Verification',
      `<div class="grid grid-2">${statusCard}${checklist}</div>`,
      'Three checks before customers can find you: a complete profile, a verified payment and admin approval.',
    ),
  };
}

/* ------------------------------------------------------------- notifications */

export async function renderNotifications(ctx) {
  let rows;
  try {
    rows = listOf(await api.get('/notifications'), 'notifications', 'items', 'results');
  } catch (err) {
    return { title: 'Notifications', html: shell(ctx, '/dashboard/notifications', 'Notifications', errorBox(err)) };
  }

  const hasUnread = rows.some((n) => !(pick(n, 'read', 'is_read', 'seen') ?? false));
  const list = rows
    .map((n) => {
      const unread = !(pick(n, 'read', 'is_read', 'seen') ?? false);
      const link = pick(n, 'link', 'url');
      const at = pick(n, 'created_at', 'createdAt');
      return `<div class="notif${unread ? ' unread' : ''}">
        <div class="notif-dot"${unread ? '' : ' style="background:var(--line-strong)"'}></div>
        <div class="notif-body">
          <strong>${esc(pick(n, 'title', 'headline', 'subject') || 'Notification')}</strong>
          <span>${esc(pick(n, 'body', 'message', 'text'))}</span>
          ${at ? `<span class="small muted">${esc(when(at))}</span>` : ''}
          ${
            link
              ? `<div style="margin-top:8px"><a class="btn btn-ghost btn-sm" href="${esc(link)}" data-link>View</a></div>`
              : ''
          }
        </div>
      </div>`;
    })
    .join('');

  return {
    title: 'Notifications',
    html: shell(
      ctx,
      '/dashboard/notifications',
      'Notifications',
      section(
        'All notifications',
        rows.length
          ? `<div class="notif-list">${list}</div>`
          : emptyState({
              icon: '🔔',
              title: 'No notifications yet',
              body: "We'll let you know when something needs your attention — inquiries, approvals and payments.",
            }),
        hasUnread ? '<button class="btn btn-ghost btn-sm" id="mark-all-read">Mark all as read</button>' : '',
      ),
    ),
    after(view) {
      const root = pageRoot(view);
      const btn = root.querySelector('#mark-all-read');
      if (!btn) return;
      btn.addEventListener('click', async () => {
        try {
          await withBusy(btn, () => api.post('/notifications/read', {}));
          root.querySelectorAll('.notif.unread').forEach((n) => n.classList.remove('unread'));
          btn.remove();
          await refreshSession();
          toast('All notifications marked as read.');
        } catch (err) {
          toastError(err);
        }
      });
    },
  };
}

/* ----------------------------------------------------------------- favorites */

export async function renderFavorites(ctx) {
  let favorites;
  try {
    favorites = listOf(await api.get('/favorites'), 'favorites', 'results', 'professionals');
  } catch (err) {
    return {
      title: 'Saved professionals',
      html: shell(ctx, '/dashboard/favorites', 'Saved professionals', errorBox(err)),
    };
  }

  const gridHtml = (list) =>
    list.length
      ? `<div class="grid grid-3">${list.map((p) => proCard(p, { favorited: true })).join('')}</div>`
      : emptyState({
          icon: '🤍',
          title: 'Nothing saved yet',
          body: 'Tap the heart on any professional card to save them here for later.',
          action: '<a class="btn btn-primary" href="/search" data-link>Find professionals</a>',
        });

  return {
    title: 'Saved professionals',
    html: shell(
      ctx,
      '/dashboard/favorites',
      isProfessional() ? 'Saved' : 'Saved professionals',
      `<div id="fav-wrap">${gridHtml(favorites)}</div>`,
      'Tap the heart on a card to remove it from your saved list.',
    ),
    after(view) {
      const root = pageRoot(view);
      const wrap = root.querySelector('#fav-wrap');
      const mapById = {};
      favorites.forEach((p) => {
        if (p?.id) mapById[p.id] = p;
      });

      const refresh = async () => {
        wrap.innerHTML = skeletons(3);
        try {
          const list = listOf(await api.get('/favorites'), 'favorites', 'results', 'professionals');
          Object.keys(mapById).forEach((key) => delete mapById[key]);
          list.forEach((p) => {
            if (p?.id) mapById[p.id] = p;
          });
          wrap.innerHTML = gridHtml(list);
        } catch (err) {
          wrap.innerHTML = alertBox('danger', esc(err?.message || 'Could not refresh your saved list.'));
        }
      };

      root.addEventListener('click', (event) => {
        const favBtn = event.target.closest('[data-fav]');
        if (!favBtn) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        (async () => {
          try {
            await api.del(`/favorites/${favBtn.dataset.fav}`);
            toast('Removed from favourites.');
            await refresh();
          } catch (err) {
            toastError(err);
          }
        })();
      });
      wireCardActions(root, mapById);
    },
  };
}

/* ------------------------------------------------------------------- history */

export async function renderHistory(ctx) {
  let history;
  try {
    history = listOf(await api.get('/search/history'), 'history', 'queries', 'searches', 'items', 'results');
  } catch (err) {
    return { title: 'Recent searches', html: shell(ctx, '/dashboard/history', 'Recent searches', errorBox(err)) };
  }

  const chips = history
    .map((item) => {
      if (item === null || item === undefined) return '';
      if (typeof item === 'string')
        return `<a class="chip" href="/search?q=${encodeURIComponent(item)}" data-link>🔍 ${esc(item)}</a>`;
      const q = pick(item, 'query', 'q', 'term', 'text');
      if (!q) return '';
      const at = pick(item, 'created_at', 'createdAt', 'searched_at', 'time');
      return `<a class="chip" href="/search?q=${encodeURIComponent(q)}" data-link>🔍 ${esc(q)}${
        at ? ` <span class="small muted">· ${esc(when(at))}</span>` : ''
      }</a>`;
    })
    .filter(Boolean);

  const cleared = () =>
    emptyState({
      icon: '🕘',
      title: 'No recent searches',
      body: 'Your recent searches appear here so you can pick up where you left off.',
      action: '<a class="btn btn-primary btn-sm" href="/search" data-link>Start searching</a>',
    });

  return {
    title: 'Recent searches',
    html: shell(
      ctx,
      '/dashboard/history',
      'Recent searches',
      section(
        'Your last searches',
        chips.length ? `<div class="pro-card-services" style="gap:8px">${chips.join('')}</div>` : cleared(),
        chips.length ? '<button class="btn btn-ghost btn-sm" id="clear-history">Clear history</button>' : '',
      ),
      'Tap a search to run it again — clearing history removes them all.',
    ),
    after(view) {
      const btn = pageRoot(view).querySelector('#clear-history');
      if (!btn) return;
      btn.addEventListener('click', async () => {
        try {
          await withBusy(btn, () => api.del('/search/history'));
          const card = btn.closest('.card');
          if (card) {
            card.innerHTML = cleared();
          }
          toast('Search history cleared.');
        } catch (err) {
          toastError(err);
        }
      });
    },
  };
}

/* ------------------------------------------------------------------ settings */

export async function renderSettings(ctx) {
  const user = state.user || {};

  const accountForm = `<form id="account-form" novalidate>
    <div class="form-grid">
      ${inputField('fullName', 'Full name', pick(user, 'full_name', 'fullName'), { placeholder: 'Your name' })}
      ${inputField('mobile', 'Mobile number', pick(user, 'mobile'), { placeholder: '10-digit mobile' })}
      <div class="field full">
        <label>Email</label>
        <input class="input" value="${esc(user.email || '')}" disabled />
        <div class="hint">Your sign-in email can't be changed here.</div>
      </div>
    </div>
    <div class="alert alert-danger" data-error hidden></div>
    <button class="btn btn-primary" type="submit">Save account details</button>
  </form>`;

  const passwordForm = `<form id="password-form" novalidate>
    <div class="form-grid">
      ${inputField('currentPassword', 'Current password', '', { type: 'password', full: true, placeholder: '••••••••' })}
      ${inputField('newPassword', 'New password', '', { type: 'password', placeholder: 'At least 8 characters' })}
      ${inputField('confirmPassword', 'Confirm new password', '', { type: 'password', placeholder: 'Repeat the new password' })}
    </div>
    <div class="alert alert-danger" data-error hidden></div>
    <button class="btn btn-primary" type="submit">Change password</button>
  </form>`;

  const themeCard = section(
    'Appearance',
    `<p class="muted small" style="margin-top:0">Work FinDoFy supports a light and a dark theme. Use the 🌙 / ☀️ <strong>theme toggle in the site footer</strong> to switch — your preference is remembered on this device.</p>`,
  );

  const sessionCard = section(
    'Session',
    `<p class="muted small" style="margin-top:0">Signed in as ${esc(user.email || '')} (${esc(
      titleCase(user.role || 'member'),
    )}).</p>
     <div style="display:flex;gap:10px;flex-wrap:wrap">
       <button class="btn btn-danger" id="sign-out">Sign out</button>
       <a class="btn btn-ghost" href="/help" data-link>Help &amp; support</a>
     </div>`,
  );

  return {
    title: 'Settings',
    html: shell(
      ctx,
      '/dashboard/settings',
      'Settings',
      `<div class="grid grid-2">${section('Account details', accountForm)}${section('Change password', passwordForm)}</div>
       <div class="grid grid-2">${themeCard}${sessionCard}</div>`,
      'Manage your account details, password and session.',
    ),
    after(view) {
      const root = pageRoot(view);

      const accountForm = root.querySelector('#account-form');
      accountForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        clearErrors(accountForm);
        const box = accountForm.querySelector('[data-error]');
        box.hidden = true;
        const data = readForm(accountForm);
        if (!String(data.fullName || '').trim()) {
          fieldError(accountForm, 'fullName', 'Your name is required.');
          box.hidden = false;
          box.textContent = 'Please fix the highlighted field.';
          return;
        }
        const btn = accountForm.querySelector('button[type=submit]');
        try {
          await withBusy(btn, () =>
            api.patch('/auth/profile', { fullName: data.fullName.trim(), mobile: String(data.mobile || '').trim() }),
          );
          await refreshSession();
          toast('Account details saved.');
        } catch (err) {
          box.hidden = false;
          box.textContent = err.message;
        }
      });

      const passwordForm = root.querySelector('#password-form');
      passwordForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        clearErrors(passwordForm);
        const box = passwordForm.querySelector('[data-error]');
        box.hidden = true;
        const data = readForm(passwordForm);
        const fail = (name, message) => {
          fieldError(passwordForm, name, message);
          box.hidden = false;
          box.textContent = 'Please fix the highlighted fields.';
        };
        if (!data.currentPassword) return fail('currentPassword', 'Enter your current password.');
        if (!data.newPassword || data.newPassword.length < 8)
          return fail('newPassword', 'The new password must be at least 8 characters.');
        if (data.newPassword !== data.confirmPassword) return fail('confirmPassword', "The passwords don't match.");
        const btn = passwordForm.querySelector('button[type=submit]');
        try {
          await withBusy(btn, () =>
            api.post('/auth/password', { currentPassword: data.currentPassword, newPassword: data.newPassword }),
          );
          passwordForm.reset();
          toast('Password changed.');
        } catch (err) {
          box.hidden = false;
          box.textContent = err.message;
        }
      });

      root.querySelector('#sign-out').addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: 'Sign out?',
          body: "You'll need to sign in again to reach your dashboard.",
          confirmText: 'Sign out',
          danger: true,
        });
        if (!ok) return;
        try {
          await api.post('/auth/logout');
        } catch {
          /* sign out locally even if the call fails */
        }
        location.assign('/');
      });
    },
  };
}
