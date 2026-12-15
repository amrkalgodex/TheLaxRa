/**
 * Administrator dashboard pages — every view lives under the shared `.dash` shell.
 * All data comes from the JSON API (never mocked, never cached locally).
 */
import { api } from '../lib/api.js';
import { navigate } from '../lib/router.js';
import {
  esc,
  money,
  fmtDate,
  timeAgo,
  titleCase,
  toast,
  toastError,
  openModal,
  confirmDialog,
  emptyState,
  statusBadge,
  readForm,
  withBusy,
} from '../lib/ui.js';

/* ------------------------------------------------------------------ layout */

const NAV = [
  ['/admin', 'Overview'],
  ['/admin/professionals', 'Professionals'],
  ['/admin/payments', 'Payments'],
  ['/admin/categories', 'Categories'],
  ['/admin/plans', 'Plans & pricing'],
  ['/admin/users', 'Users'],
  ['/admin/reports', 'Reports'],
  ['/admin/audit', 'Audit log'],
  ['/admin/settings', 'Settings'],
];

/** Shared dashboard shell: sidebar + main column. `active` is the route pattern. */
function shell(title, subtitle, body, active) {
  return `<div class="container">
    <div class="dash">
      <aside class="dash-nav">
        ${NAV.map(
          ([href, label]) =>
            `<a href="${href}" data-link data-nav="${href}" class="${href === active ? 'on' : ''}">${esc(label)}</a>`,
        ).join('')}
      </aside>
      <div class="dash-main">
        <div class="dash-title">
          <div>
            <h1>${esc(title)}</h1>
            ${subtitle ? `<p class="muted" style="margin:6px 0 0">${esc(subtitle)}</p>` : ''}
          </div>
        </div>
        ${body}
      </div>
    </div>
  </div>`;
}

/** A page body: one persistent panel (`#admin-panel`) whose content is filled in `after`. */
function panel(initial) {
  return `<div id="admin-panel"><div data-content>${initial}</div></div>`;
}

const loadingBlock = (height = 300) => `<div class="skeleton" style="height:${height}px"></div>`;
const alertDanger = (message) => `<div class="alert alert-danger">${esc(message)}</div>`;

const statCard = (label, value, sub = '') =>
  `<div class="stat"><div class="stat-label">${esc(label)}</div><div class="stat-value">${esc(value)}</div>${
    sub ? `<div class="stat-sub">${esc(sub)}</div>` : ''
  }</div>`;

const statsSkeleton = () =>
  `<div class="stat-grid">${Array.from({ length: 8 }, () => '<div class="skeleton" style="height:104px"></div>').join('')}</div>`;

/** Compact table helper — `rows` is already-rendered `<tr>` markup. */
function table(cols, rows) {
  return `<div class="table-wrap"><table class="table">
    <thead><tr>${cols.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead>
    <tbody>${rows}</tbody>
  </table></div>`;
}

const tabsRow = (tabs, current) =>
  `<div class="tabs">${tabs
    .map(
      ([key, label]) =>
        `<button type="button" class="${key === current ? 'on' : ''}" data-act="tab" data-tab="${esc(key)}">${esc(label)}</button>`,
    )
    .join('')}</div>`;

const searchForm = (value, placeholder) =>
  `<form data-search class="row" style="flex:1;min-width:260px">
    <input class="input" name="q" value="${esc(value || '')}" placeholder="${esc(placeholder)}" />
    <button class="btn btn-primary btn-sm" type="submit">Search</button>
  </form>`;

/* --------------------------------------------------------- data normalisers */

/** Picks the first array in a response (`data.list`, `data.rows`, …). */
function listOf(data, ...keys) {
  if (Array.isArray(data)) return data;
  for (const key of keys) if (Array.isArray(data?.[key])) return data[key];
  if (data && typeof data === 'object') {
    const arr = Object.values(data).find(Array.isArray);
    if (arr) return arr;
  }
  return [];
}

/** First finite number among the given key aliases. */
function num(data, ...keys) {
  for (const key of keys) {
    const value = Number(data?.[key]);
    if (Number.isFinite(value)) return value;
  }
  return 0;
}

const isErr = (value) => value instanceof Error;

/** Payment status badge (the generic statusBadge labels don't fit payments). */
function payBadge(status) {
  const map = {
    pending: ['badge-warn', 'Pending'],
    submitted: ['badge-warn', 'Awaiting verification'],
    verified: ['badge-ok', 'Verified'],
    rejected: ['badge-danger', 'Rejected'],
    unpaid: ['badge', 'Not paid'],
    paid: ['badge-ok', 'Paid'],
  };
  const [cls, label] = map[status] || ['badge', titleCase(String(status || '—'))];
  return `<span class="badge ${cls}">${esc(label)}</span>`;
}

const proName = (p) => p.business_name || p.full_name || 'Unnamed professional';
const locationOf = (p) => [p.locality, p.city, p.state].filter(Boolean).join(', ') || '—';

/* ---------------------------------------------------------- shared mutations */

/** Textarea modal that resolves to the entered text, or `null` when cancelled. */
function promptModal({ title, intro, label, placeholder = '', confirmText = 'Submit', required = true }) {
  return new Promise((resolve) => {
    openModal({
      title,
      body: `<form id="wf-prompt" novalidate>
        ${intro ? `<p class="muted small">${esc(intro)}</p>` : ''}
        <div class="field">
          <label for="wf-reason">${esc(label)}</label>
          <textarea class="textarea" id="wf-reason" name="reason" ${required ? 'required' : ''} placeholder="${esc(placeholder)}"></textarea>
        </div>
      </form>`,
      footer: `<button class="btn btn-ghost" type="button" data-cancel>Cancel</button>
               <button class="btn btn-primary" type="submit" form="wf-prompt">${esc(confirmText)}</button>`,
      onMount(backdrop, close) {
        backdrop.querySelector('[data-cancel]').addEventListener('click', () => {
          close();
          resolve(null);
        });
        backdrop.querySelector('#wf-prompt').addEventListener('submit', (event) => {
          event.preventDefault();
          const value = String(readForm(event.currentTarget).reason || '').trim();
          if (required && !value) {
            toast('Please describe the reason first.', 'error');
            return;
          }
          close();
          resolve(value);
        });
      },
    });
  });
}

/** Runs a mutation with a busy button, toasts the result, then refreshes. */
async function mutate(btn, request, okMessage, fill) {
  try {
    await withBusy(btn, request);
    toast(okMessage);
  } catch (err) {
    toastError(err);
  }
  await fill();
}

async function approveProfessional(btn, fill) {
  await mutate(
    btn,
    () =>
      api.patch(`/admin/professionals/${btn.dataset.id}`, {
        approvalStatus: 'approved',
        isPublished: true,
      }),
    'Profile approved and published.',
    fill,
  );
}

async function rejectProfessional(btn, fill) {
  const reason = await promptModal({
    title: 'Reject profile',
    intro: 'The professional is told why their profile was rejected, so they can fix and resubmit it.',
    label: 'Reason for rejection',
    placeholder: 'e.g. Business details could not be verified from the document',
    confirmText: 'Reject profile',
  });
  if (reason == null) return;
  await mutate(
    btn,
    () =>
      api.patch(`/admin/professionals/${btn.dataset.id}`, {
        approvalStatus: 'rejected',
        isPublished: false,
        reason,
      }),
    'Profile rejected.',
    fill,
  );
}

async function verifyPayment(btn, fill) {
  const ok = await confirmDialog({
    title: 'Verify payment',
    body: 'Confirm the UTR was received in the UPI account. This activates the paid plan for the professional.',
    confirmText: 'Verify payment',
  });
  if (!ok) return;
  await mutate(btn, () => api.patch(`/admin/payments/${btn.dataset.id}`, { action: 'approve' }), 'Payment verified.', fill);
}

async function rejectPayment(btn, fill) {
  const note = await promptModal({
    title: 'Reject payment',
    intro: 'The professional will see this note and can submit a new UTR.',
    label: 'Reason / note for the professional',
    placeholder: 'e.g. This UTR does not match any credit on our account',
    confirmText: 'Reject payment',
  });
  if (note == null) return;
  await mutate(btn, () => api.patch(`/admin/payments/${btn.dataset.id}`, { action: 'reject', note }), 'Payment rejected.', fill);
}

/** Delegated click dispatcher for one panel. */
function wireActions(panel, handlers) {
  panel.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-act]');
    if (!btn) return;
    handlers[btn.dataset.act]?.(btn, event);
  });
}

/* ================================================================== OVERVIEW */

export async function renderOverview() {
  const html = shell(
    'Overview',
    'Marketplace health at a glance — approvals and payment checks first.',
    panel(`${statsSkeleton()}${loadingBlock(240)}${loadingBlock(240)}`),
    '/admin',
  );
  return { title: 'Admin overview', html, after: setupOverview };
}

/** UTR verification queue: submitted references first, fresh unpaid intents as fallback. */
async function fetchUtrQueue() {
  let list = listOf(await api.get('/admin/payments?status=submitted'), 'payments');
  if (!list.length) list = listOf(await api.get('/admin/payments?status=pending'), 'payments');
  return list;
}

async function setupOverview(view) {
  const panelEl = view.querySelector('#admin-panel');
  const box = panelEl.querySelector('[data-content]');

  const fill = async () => {
    const [overview, pros, pays] = await Promise.all([
      api.get('/admin/overview').catch((err) => err),
      api.get('/admin/professionals?status=pending').catch((err) => err),
      fetchUtrQueue().catch((err) => err),
    ]);

    const statsHtml = isErr(overview)
      ? alertDanger(overview.message)
      : `<div class="stat-grid">
          ${statCard('Total users', num(overview, 'totalUsers', 'total_users', 'users', 'userCount', 'user_count').toLocaleString('en-IN'))}
          ${statCard('Total professionals', num(overview, 'totalProfessionals', 'total_professionals', 'professionals').toLocaleString('en-IN'))}
          ${statCard('Active professionals', num(overview, 'activeProfessionals', 'active_professionals').toLocaleString('en-IN'))}
          ${statCard('Pending approvals', num(overview, 'pendingProfessionals', 'pending_professionals', 'pendingApprovals', 'pending_approvals'))}
          ${statCard('Rejected profiles', num(overview, 'rejectedProfiles', 'rejected_profiles', 'rejectedProfessionals', 'rejected_professionals'))}
          ${statCard('Pending payments', num(overview, 'pendingPayments', 'pending_payments'))}
          ${statCard('Verified payments', num(overview, 'verifiedPayments', 'verified_payments'))}
          ${statCard('Total collected', money(num(overview, 'totalCollected', 'total_collected', 'collected', 'revenue')))}
        </div>`;

    const prosList = isErr(pros) ? [] : listOf(pros, 'professionals').slice(0, 8);
    const prosHtml = `<div class="card card-flush">
      <div class="card-head" style="padding:22px 22px 0"><h3>Newest pending profiles</h3><a class="btn btn-ghost btn-sm" href="/admin/professionals" data-link>View all</a></div>
      ${
        isErr(pros)
          ? `<div style="padding:22px">${alertDanger(pros.message)}</div>`
          : prosList.length
            ? table(
                ['Professional', 'Category', 'Submitted', 'Actions'],
                prosList.map(
                  (p) => `<tr>
                    <td><strong>${esc(p.full_name || 'Unknown')}</strong>${p.business_name ? `<div class="small muted">${esc(p.business_name)}</div>` : ''}</td>
                    <td>${esc(p.service_category || p.profession || '—')}</td>
                    <td>${esc(fmtDate(p.created_at))}</td>
                    <td class="actions">
                      <button class="btn btn-success btn-sm" data-act="approve" data-id="${esc(p.id)}">Approve</button>
                      <button class="btn btn-danger btn-sm" data-act="reject" data-id="${esc(p.id)}">Reject</button>
                    </td>
                  </tr>`,
                ),
              )
            : `<div style="padding:22px">${emptyState({ icon: '✅', title: 'No pending profiles', body: 'Every submission has been reviewed.' })}</div>`
      }
    </div>`;

    const paysList = isErr(pays) ? [] : pays.slice(0, 8);
    const paysHtml = `<div class="card card-flush">
      <div class="card-head" style="padding:22px 22px 0"><h3>Payments awaiting verification</h3><a class="btn btn-ghost btn-sm" href="/admin/payments" data-link>View all</a></div>
      ${
        isErr(pays)
          ? `<div style="padding:22px">${alertDanger(pays.message)}</div>`
          : paysList.length
            ? table(
                ['Professional', 'Amount', 'UTR', 'Submitted', 'Actions'],
                paysList.map(
                  (p) => `<tr>
                    <td><strong>${esc(p.professional_name || p.business_name || p.owner_email || '—')}</strong></td>
                    <td>${money(p.amount)}</td>
                    <td><code>${esc(p.utr || '—')}</code></td>
                    <td>${esc(fmtDate(p.utr_submitted_at || p.created_at))}</td>
                    <td class="actions"><button class="btn btn-primary btn-sm" data-act="verify" data-id="${esc(p.id)}">Verify</button></td>
                  </tr>`,
                ),
              )
            : `<div style="padding:22px">${emptyState({ icon: '💳', title: 'No UTRs to verify', body: 'Submitted payment references will appear here.' })}</div>`
      }
    </div>`;

    if (box?.isConnected) box.innerHTML = `${statsHtml}${prosHtml}${paysHtml}`;
  };

  wireActions(panelEl, {
    approve: (btn) => approveProfessional(btn, fill),
    reject: (btn) => rejectProfessional(btn, fill),
    verify: (btn) => verifyPayment(btn, fill),
  });
  await fill();
}

/* ============================================================= PROFESSIONALS */

export async function renderProfessionals(ctx) {
  const status = ctx.query.status || 'pending';
  const q = ctx.query.q || '';
  const tabs = [
    ['pending', 'Pending'],
    ['approved', 'Approved'],
    ['rejected', 'Rejected'],
    ['all', 'All'],
  ];

  const html = shell(
    'Professionals',
    'Review submissions, publish profiles and manage memberships.',
    `<div id="admin-panel">
      <div class="card">
        <div class="card-head" style="margin-bottom:12px">${tabsRow(tabs, status)}</div>
        ${searchForm(q, 'Search by name, business, category or mobile…')}
      </div>
      <div data-content>${loadingBlock(320)}</div>
    </div>`,
    '/admin/professionals',
  );
  return { title: 'Professionals', html, after: (view) => setupProfessionals(view, { status, q }) };
}

async function setupProfessionals(view, { status, q }) {
  const panelEl = view.querySelector('#admin-panel');
  const box = panelEl.querySelector('[data-content]');
  let byId = {};

  const fill = async () => {
    const params = new URLSearchParams({ status });
    if (q) params.set('q', q);
    try {
      const data = await api.get(`/admin/professionals?${params}`);
      const list = listOf(data, 'professionals');
      byId = Object.fromEntries(list.map((p) => [p.id, p]));
      if (box?.isConnected) box.innerHTML = list.length
        ? table(
            ['Professional', 'Category', 'Location', 'Experience', 'Approval', 'Payment', 'Submitted', 'Actions'],
            list.map((p) => {
              const actions = [];
              if (p.approval_status !== 'approved')
                actions.push(`<button class="btn btn-success btn-sm" data-act="approve" data-id="${esc(p.id)}">Approve</button>`);
              if (p.approval_status !== 'rejected')
                actions.push(`<button class="btn btn-danger btn-sm" data-act="reject" data-id="${esc(p.id)}">Reject</button>`);
              actions.push(
                `<button class="btn btn-ghost btn-sm" data-act="publish" data-id="${esc(p.id)}">${p.is_published ? 'Unpublish' : 'Publish'}</button>`,
                `<button class="btn btn-ghost btn-sm" data-act="suspend" data-id="${esc(p.id)}">${p.is_active ? 'Suspend' : 'Activate'}</button>`,
                `<button class="btn btn-ghost btn-sm" data-act="view" data-id="${esc(p.id)}">View</button>`,
              );
              return `<tr>
                <td><strong>${esc(p.full_name || 'Unknown')}</strong>${p.business_name ? `<div class="small muted">${esc(p.business_name)}</div>` : ''}</td>
                <td>${esc(p.service_category || p.profession || '—')}</td>
                <td>${esc(locationOf(p))}</td>
                <td>${Number(p.experience || 0)} yrs</td>
                <td>${statusBadge(p.approval_status)}</td>
                <td>${payBadge(p.payment_status)}</td>
                <td>${esc(fmtDate(p.created_at))}</td>
                <td class="actions">${actions.join('')}</td>
              </tr>`;
            }),
          )
        : emptyState({
            icon: '🗂️',
            title: 'No professionals found',
            body: q
              ? `Nothing matches “${q}” in this tab.`
              : 'Profiles in this approval state will show up here.',
          });
    } catch (err) {
      if (box?.isConnected) box.innerHTML = alertDanger(err.message);
    }
  };

  const go = (nextStatus, nextQ = q) => {
    const params = new URLSearchParams({ status: nextStatus || 'pending' });
    if (nextQ) params.set('q', nextQ);
    navigate(`/admin/professionals?${params}`);
  };

  wireActions(panelEl, {
    tab: (btn) => go(btn.dataset.tab),
    approve: (btn) => approveProfessional(btn, fill),
    reject: (btn) => rejectProfessional(btn, fill),
    publish: (btn) => {
      const p = byId[btn.dataset.id];
      mutate(
        btn,
        () => api.patch(`/admin/professionals/${btn.dataset.id}`, { isPublished: !p?.is_published }),
        p?.is_published ? 'Profile unpublished.' : 'Profile published.',
        fill,
      );
    },
    suspend: (btn) => {
      const p = byId[btn.dataset.id];
      mutate(
        btn,
        () => api.patch(`/admin/professionals/${btn.dataset.id}`, { isActive: !(p?.is_active ?? true) }),
        p?.is_active ? 'Professional suspended.' : 'Professional reactivated.',
        fill,
      );
    },
    view: (btn) => viewProfessional(byId[btn.dataset.id]),
  });

  panelEl.addEventListener('submit', (event) => {
    const form = event.target.closest('[data-search]');
    if (!form) return;
    event.preventDefault();
    go(status, String(readForm(form).q || '').trim());
  });

  await fill();
}

function viewProfessional(p) {
  if (!p) return;
  const detail = (label, value) =>
    value === undefined || value === null || value === '' ? '' : `<div><dt>${esc(label)}</dt><dd>${value}</dd></div>`;
  const gallery = (p.gallery_images || []).slice(0, 8);
  const services = p.services || [];
  openModal({
    title: proName(p),
    wide: true,
    body: `
      <dl class="detail-list">
        ${detail('Full name', esc(p.full_name || '—'))}
        ${detail('Business', esc(p.business_name || '—'))}
        ${detail('Owner email', esc(p.owner_email || p.email || '—'))}
        ${detail('Mobile', esc(p.mobile_number || '—'))}
        ${detail('Category', esc(p.service_category || p.profession || '—'))}
        ${detail('Location', esc(locationOf(p)))}
        ${detail('Full address', esc(p.full_address || '—'))}
        ${detail('Experience', `${Number(p.experience || 0)} yrs`)}
        ${detail('Approval', statusBadge(p.approval_status))}
        ${detail('Payment', payBadge(p.payment_status))}
        ${detail('Published', esc(p.is_published ? 'Yes' : 'No'))}
        ${detail('Account', esc(p.is_active === false ? 'Suspended' : 'Active'))}
        ${p.rejection_reason ? detail('Rejection reason', esc(p.rejection_reason)) : ''}
        ${detail('Submitted', esc(fmtDate(p.created_at)))}
      </dl>
      ${p.description ? `<h4 style="margin:18px 0 6px">About</h4><p>${esc(p.description)}</p>` : ''}
      ${
        services.length
          ? `<h4 style="margin:18px 0 6px">Services</h4><div class="row" style="gap:6px">${services
              .map((s) => `<span class="chip">${esc(s)}</span>`)
              .join('')}</div>`
          : ''
      }
      ${
        gallery.length
          ? `<h4 style="margin:18px 0 6px">Gallery</h4><div class="row" style="gap:8px">${gallery
              .map(
                (src) =>
                  `<img src="${esc(src)}" alt="Gallery image" loading="lazy" style="width:78px;height:78px;object-fit:cover;border-radius:10px;border:1px solid var(--line)" />`,
              )
              .join('')}</div>`
          : ''
      }
      ${
        p.verification_document_url
          ? `<div class="alert alert-info" style="margin-top:18px">A verification document is attached — <a href="${esc(
              p.verification_document_url,
            )}" target="_blank" rel="noopener">open it</a> before deciding.</div>`
          : ''
      }`,
  });
}

/* ================================================================= PAYMENTS */

export async function renderPayments(ctx) {
  const status = ctx.query.status || 'pending';
  const tabs = [
    ['pending', 'Pending'],
    ['submitted', 'Submitted'],
    ['verified', 'Verified'],
    ['rejected', 'Rejected'],
    ['all', 'All'],
  ];

  const html = shell(
    'Payments',
    'Verify submitted UTR references and keep the membership revenue flowing.',
    `<div id="admin-panel">
      <div class="card"><div class="card-head" style="margin-bottom:0">${tabsRow(tabs, status)}</div></div>
      <div data-content>${loadingBlock(320)}</div>
    </div>`,
    '/admin/payments',
  );
  return { title: 'Payments', html, after: (view) => setupPayments(view, status) };
}

async function setupPayments(view, status) {
  const panelEl = view.querySelector('#admin-panel');
  const box = panelEl.querySelector('[data-content]');

  const fill = async () => {
    const [listRes, verifiedRes] = await Promise.all([
      api.get(`/admin/payments?status=${encodeURIComponent(status)}`).catch((err) => err),
      api.get('/admin/payments?status=verified').catch((err) => err),
    ]);

    let totals = '';
    if (isErr(verifiedRes)) {
      totals = alertDanger(verifiedRes.message);
    } else {
      const verified = listOf(verifiedRes, 'payments');
      totals = `<div class="stat-grid">
        ${statCard('Verified payments', verified.length.toLocaleString('en-IN'))}
        ${statCard('Amount collected', money(verified.reduce((sum, p) => sum + Number(p.amount || 0), 0)))}
      </div>`;
    }

    let bodyHtml;
    if (isErr(listRes)) {
      bodyHtml = alertDanger(listRes.message);
    } else {
      const list = listOf(listRes, 'payments');
      bodyHtml = list.length
        ? table(
            ['Professional', 'Plan', 'Amount', 'Method', 'UTR', 'Submitted', 'Status', 'Actions'],
            list.map((p) => {
              const needsCheck = p.status === 'pending' || p.status === 'submitted';
              return `<tr>
                <td><strong>${esc(p.professional_name || p.business_name || p.owner_email || '—')}</strong></td>
                <td>${esc(p.plan_name || '—')}</td>
                <td>${money(p.amount)}</td>
                <td>${esc(titleCase(p.method || '—'))}</td>
                <td>${p.utr ? `<code>${esc(p.utr)}</code>` : '<span class="muted">—</span>'}</td>
                <td>${esc(fmtDate(p.utr_submitted_at || p.created_at))}</td>
                <td>${payBadge(p.status)}</td>
                <td class="actions">${
                  needsCheck
                    ? `<button class="btn btn-primary btn-sm" data-act="verify" data-id="${esc(p.id)}">Verify</button>
                       <button class="btn btn-danger btn-sm" data-act="rejectpay" data-id="${esc(p.id)}">Reject</button>`
                    : '<span class="muted small">—</span>'
                }</td>
              </tr>`;
            }),
          )
        : emptyState({ icon: '🧾', title: 'No payments here', body: 'Payments in this state will show up here.' });
    }

    if (box?.isConnected) box.innerHTML = `${totals}${bodyHtml}`;
  };

  wireActions(panelEl, {
    tab: (btn) => navigate(`/admin/payments?status=${btn.dataset.tab}`),
    verify: (btn) => verifyPayment(btn, fill),
    rejectpay: (btn) => rejectPayment(btn, fill),
  });
  await fill();
}

/* =============================================================== CATEGORIES */

export async function renderCategories() {
  const html = shell(
    'Categories',
    'The service categories professionals are listed under.',
    `<div id="admin-panel">
      <div class="card"><div class="card-head" style="margin-bottom:0">
        <span class="muted small">Categories only show in search once they have listed professionals.</span>
        <button class="btn btn-primary btn-sm" data-act="add">Add category</button>
      </div></div>
      <div data-content>${loadingBlock(320)}</div>
    </div>`,
    '/admin/categories',
  );
  return { title: 'Categories', html, after: setupCategories };
}

async function fetchCategories() {
  try {
    return listOf(await api.get('/admin/categories'), 'categories');
  } catch {
    return listOf(await api.get('/categories'), 'categories');
  }
}

async function setupCategories(view) {
  const panelEl = view.querySelector('#admin-panel');
  const box = panelEl.querySelector('[data-content]');
  let byId = {};

  const fill = async () => {
    try {
      const list = await fetchCategories();
      byId = Object.fromEntries(list.map((c) => [c.id, c]));
      if (box?.isConnected) box.innerHTML = list.length
        ? table(
            ['Icon', 'Name', 'Description', 'Professionals', 'Status', 'Actions'],
            list.map(
              (c) => `<tr>
                <td style="font-size:1.3rem">${esc(c.icon || '📁')}</td>
                <td><strong>${esc(c.name)}</strong></td>
                <td class="small muted">${esc(c.description || '—')}</td>
                <td>${c.professionalCount ?? c.professional_count ?? '—'}</td>
                <td>${c.is_active === false ? '<span class="badge">Inactive</span>' : statusBadge('active')}</td>
                <td class="actions">
                  <button class="btn btn-ghost btn-sm" data-act="toggle" data-id="${esc(c.id)}">${c.is_active === false ? 'Activate' : 'Deactivate'}</button>
                  <button class="btn btn-ghost btn-sm" data-act="edit" data-id="${esc(c.id)}">Edit</button>
                  <button class="btn btn-danger btn-sm" data-act="delete" data-id="${esc(c.id)}">Delete</button>
                </td>
              </tr>`,
            ),
          )
        : emptyState({ icon: '🏷️', title: 'No categories yet', body: 'Add your first service category to get listings started.' });
    } catch (err) {
      if (box?.isConnected) box.innerHTML = alertDanger(err.message);
    }
  };

  wireActions(panelEl, {
    add: () => categoryModal(null, fill),
    edit: (btn) => categoryModal(byId[btn.dataset.id], fill),
    toggle: (btn) => {
      const c = byId[btn.dataset.id];
      mutate(
        btn,
        () => api.patch(`/admin/categories/${btn.dataset.id}`, { isActive: c?.is_active === false }),
        c?.is_active === false ? 'Category activated.' : 'Category deactivated.',
        fill,
      );
    },
    delete: async (btn) => {
      const c = byId[btn.dataset.id];
      const ok = await confirmDialog({
        title: 'Delete category',
        body: `Delete “${c?.name || 'this category'}”? Professionals keep their profiles but lose this listing category.`,
        confirmText: 'Delete',
        danger: true,
      });
      if (!ok) return;
      await mutate(btn, () => api.del(`/admin/categories/${btn.dataset.id}`), 'Category deleted.', fill);
    },
  });
  await fill();
}

function categoryModal(category, fill) {
  const isEdit = Boolean(category);
  openModal({
    title: isEdit ? `Edit “${category.name}”` : 'Add category',
    body: `<form id="wf-category" novalidate>
      <div class="field">
        <label for="cat-name">Name</label>
        <input class="input" id="cat-name" name="name" required value="${esc(category?.name || '')}" placeholder="e.g. PVC Panel Fitter" />
      </div>
      <div class="field">
        <label for="cat-icon">Icon (emoji)</label>
        <input class="input" id="cat-icon" name="icon" value="${esc(category?.icon || '')}" placeholder="🔧" />
      </div>
      <div class="field">
        <label for="cat-desc">Description</label>
        <textarea class="textarea" id="cat-desc" name="description" placeholder="What kind of work belongs in this category?">${esc(category?.description || '')}</textarea>
      </div>
    </form>`,
    footer: `<button class="btn btn-ghost" type="button" data-cancel>Cancel</button>
             <button class="btn btn-primary" type="submit" form="wf-category">${isEdit ? 'Save changes' : 'Add category'}</button>`,
    onMount(backdrop, close) {
      backdrop.querySelector('[data-cancel]').addEventListener('click', close);
      const form = backdrop.querySelector('#wf-category');
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const payload = readForm(form);
        if (!String(payload.name || '').trim()) {
          toast('Give the category a name first.', 'error');
          return;
        }
        const button = backdrop.querySelector('button[type=submit]');
        try {
          await withBusy(button, async () => {
            if (isEdit) await api.patch(`/admin/categories/${category.id}`, payload);
            else await api.post('/admin/categories', payload);
          });
          close();
          toast(isEdit ? 'Category updated.' : 'Category added.');
        } catch (err) {
          toastError(err);
        }
        await fill();
      });
    },
  });
}

/* ==================================================================== PLANS */

export async function renderPlans() {
  const html = shell(
    'Plans & pricing',
    'Membership plans professionals can buy to publish their profiles.',
    `<div id="admin-panel">
      <div class="card"><div class="card-head" style="margin-bottom:0">
        <span class="muted small">Inactive plans stay purchasable-history but are hidden from checkout.</span>
        <button class="btn btn-primary btn-sm" data-act="add">Add plan</button>
      </div></div>
      <div data-content>${loadingBlock(320)}</div>
    </div>`,
    '/admin/plans',
  );
  return { title: 'Plans & pricing', html, after: setupPlans };
}

async function fetchPlans() {
  try {
    return listOf(await api.get('/admin/plans'), 'plans');
  } catch {
    return listOf(await api.get('/plans'), 'plans');
  }
}

async function setupPlans(view) {
  const panelEl = view.querySelector('#admin-panel');
  const box = panelEl.querySelector('[data-content]');
  let byId = {};

  const fill = async () => {
    try {
      const list = await fetchPlans();
      byId = Object.fromEntries(list.map((p) => [p.id, p]));
      if (box?.isConnected) box.innerHTML = list.length
        ? `<div class="grid grid-2">${list.map(renderPlanCard).join('')}</div>`
        : emptyState({ icon: '💠', title: 'No plans yet', body: 'Create the first membership plan for professionals.' });
    } catch (err) {
      if (box?.isConnected) box.innerHTML = alertDanger(err.message);
    }
  };

  const renderPlanCard = (p) =>
    `<div class="card">
      <div class="card-head">
        <div>
          <h3>${esc(p.name)} <span class="chip chip-ghost">${esc(p.code || '')}</span></h3>
          <div class="muted small">${Number(p.duration_days || p.durationDays || 0)} days</div>
        </div>
        ${p.is_active === false ? '<span class="badge">Inactive</span>' : statusBadge('active')}
      </div>
      <div class="stat-value" style="font-size:1.5rem;margin-bottom:10px">${money(p.price)}</div>
      ${(p.benefits || []).length ? `<ul class="small muted" style="margin:0 0 14px;padding-left:18px">${p.benefits.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : ''}
      <div class="row">
        <button class="btn btn-ghost btn-sm" data-act="toggle" data-id="${esc(p.id)}">${p.is_active === false ? 'Activate' : 'Deactivate'}</button>
        <button class="btn btn-primary btn-sm" data-act="edit" data-id="${esc(p.id)}">Edit</button>
      </div>
    </div>`;

  wireActions(panelEl, {
    add: () => planModal(null, fill),
    edit: (btn) => planModal(byId[btn.dataset.id], fill),
    toggle: (btn) => {
      const p = byId[btn.dataset.id];
      mutate(
        btn,
        () => api.patch(`/admin/plans/${btn.dataset.id}`, { isActive: p?.is_active === false }),
        p?.is_active === false ? 'Plan activated.' : 'Plan deactivated.',
        fill,
      );
    },
  });
  await fill();
}

function planModal(plan, fill) {
  const isEdit = Boolean(plan);
  const benefits = (plan?.benefits || []).join('\n');
  openModal({
    title: isEdit ? `Edit “${plan.name}”` : 'Add plan',
    body: `<form id="wf-plan" novalidate>
      <div class="field">
        <label for="plan-name">Name</label>
        <input class="input" id="plan-name" name="name" required value="${esc(plan?.name || '')}" placeholder="e.g. Growth Annual" />
      </div>
      <div class="field">
        <label for="plan-code">Code</label>
        <input class="input" id="plan-code" name="code" required value="${esc(plan?.code || '')}" placeholder="e.g. growth-annual" />
      </div>
      <div class="grid grid-2" style="gap:0 16px">
        <div class="field">
          <label for="plan-price">Price (₹, whole rupees)</label>
          <input class="input" id="plan-price" name="price" type="number" min="0" step="1" required value="${esc(String(plan?.price ?? ''))}" placeholder="1999" />
        </div>
        <div class="field">
          <label for="plan-duration">Duration (days)</label>
          <input class="input" id="plan-duration" name="durationDays" type="number" min="1" step="1" required value="${esc(String(plan?.duration_days ?? plan?.durationDays ?? ''))}" placeholder="365" />
        </div>
      </div>
      <div class="field">
        <label for="plan-benefits">Benefits (one per line)</label>
        <textarea class="textarea" id="plan-benefits" name="benefits" placeholder="Publish your profile&#10;Appear in search results&#10;Priority support">${esc(benefits)}</textarea>
      </div>
    </form>`,
    footer: `<button class="btn btn-ghost" type="button" data-cancel>Cancel</button>
             <button class="btn btn-primary" type="submit" form="wf-plan">${isEdit ? 'Save changes' : 'Add plan'}</button>`,
    onMount(backdrop, close) {
      backdrop.querySelector('[data-cancel]').addEventListener('click', close);
      const form = backdrop.querySelector('#wf-plan');
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const raw = readForm(form);
        const payload = {
          name: String(raw.name || '').trim(),
          code: String(raw.code || '').trim(),
          price: Number(raw.price),
          durationDays: Number(raw.durationDays),
          benefits: String(raw.benefits || '')
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean),
        };
        if (!payload.name || !payload.code || !Number.isFinite(payload.price) || !Number.isFinite(payload.durationDays)) {
          toast('Please fill in name, code, price and duration.', 'error');
          return;
        }
        const button = backdrop.querySelector('button[type=submit]');
        try {
          await withBusy(button, async () => {
            if (isEdit) await api.patch(`/admin/plans/${plan.id}`, payload);
            else await api.post('/admin/plans', payload);
          });
          close();
          toast(isEdit ? 'Plan updated.' : 'Plan added.');
        } catch (err) {
          toastError(err);
        }
        await fill();
      });
    },
  });
}

/* ==================================================================== USERS */

export async function renderUsers(ctx) {
  const role = ctx.query.role || '';
  const q = ctx.query.q || '';
  const tabs = [
    ['', 'All'],
    ['customer', 'Customers'],
    ['professional', 'Professionals'],
    ['admin', 'Admins'],
  ];

  const html = shell(
    'Users',
    'Every account on the marketplace, with suspend and cleanup controls.',
    `<div id="admin-panel">
      <div class="card">
        <div class="card-head" style="margin-bottom:12px">${tabsRow(tabs, role)}</div>
        ${searchForm(q, 'Search by name or email…')}
      </div>
      <div data-content>${loadingBlock(320)}</div>
    </div>`,
    '/admin/users',
  );
  return { title: 'Users', html, after: (view) => setupUsers(view, { role, q }) };
}

async function setupUsers(view, { role, q }) {
  const panelEl = view.querySelector('#admin-panel');
  const box = panelEl.querySelector('[data-content]');
  let byId = {};

  const go = (nextRole, nextQ = q) => {
    const params = new URLSearchParams();
    if (nextRole) params.set('role', nextRole);
    if (nextQ) params.set('q', nextQ);
    const qs = params.toString();
    navigate(`/admin/users${qs ? `?${qs}` : ''}`);
  };

  const fill = async () => {
    const params = new URLSearchParams();
    if (role) params.set('role', role);
    if (q) params.set('q', q);
    try {
      const data = await api.get(`/admin/users?${params}`);
      const list = listOf(data, 'users');
      byId = Object.fromEntries(list.map((u) => [u.id, u]));
      if (box?.isConnected) box.innerHTML = list.length
        ? table(
            ['Name', 'Email', 'Mobile', 'Role', 'Status', 'Joined', 'Actions'],
            list.map(
              (u) => `<tr>
                <td><strong>${esc(u.full_name || 'Unknown')}</strong></td>
                <td>${esc(u.email || '—')}</td>
                <td>${esc(u.mobile || '—')}</td>
                <td><span class="badge ${u.role === 'admin' ? 'badge-gold' : u.role === 'professional' ? 'badge-info' : ''}">${esc(titleCase(u.role || '—'))}</span></td>
                <td>${u.status === 'suspended' ? '<span class="badge badge-danger">Suspended</span>' : statusBadge(u.status)}</td>
                <td>${esc(fmtDate(u.created_at))}</td>
                <td class="actions">
                  <button class="btn btn-ghost btn-sm" data-act="suspend" data-id="${esc(u.id)}">${u.status === 'active' ? 'Suspend' : 'Activate'}</button>
                  <button class="btn btn-danger btn-sm" data-act="delete" data-id="${esc(u.id)}">Delete</button>
                </td>
              </tr>`,
            ),
          )
        : emptyState({ icon: '👥', title: 'No users found', body: q ? `Nothing matches “${q}”.` : 'Accounts will show up here.' });
    } catch (err) {
      if (box?.isConnected) box.innerHTML = alertDanger(err.message);
    }
  };

  wireActions(panelEl, {
    tab: (btn) => go(btn.dataset.tab),
    suspend: (btn) => {
      const u = byId[btn.dataset.id];
      mutate(
        btn,
        () => api.patch(`/admin/users/${btn.dataset.id}`, { status: u?.status === 'active' ? 'suspended' : 'active' }),
        u?.status === 'active' ? 'User suspended.' : 'User reactivated.',
        fill,
      );
    },
    delete: async (btn) => {
      const u = byId[btn.dataset.id];
      const ok = await confirmDialog({
        title: 'Delete user',
        body: `Permanently delete “${u?.full_name || 'this user'}”? Their listings and payments are removed too.`,
        confirmText: 'Delete',
        danger: true,
      });
      if (!ok) return;
      await mutate(btn, () => api.del(`/admin/users/${btn.dataset.id}`), 'User deleted.', fill);
    },
  });

  panelEl.addEventListener('submit', (event) => {
    const form = event.target.closest('[data-search]');
    if (!form) return;
    event.preventDefault();
    go(role, String(readForm(form).q || '').trim());
  });

  await fill();
}

/* ================================================================== REPORTS */

export async function renderReports() {
  const html = shell(
    'Reports',
    'Customer reports about professionals, newest first.',
    panel(loadingBlock(320)),
    '/admin/reports',
  );
  return { title: 'Reports', html, after: setupReports };
}

async function setupReports(view) {
  const panelEl = view.querySelector('#admin-panel');
  const box = panelEl.querySelector('[data-content]');

  const fill = async () => {
    try {
      const data = await api.get('/admin/reports');
      const list = listOf(data, 'reports');
      if (box?.isConnected) box.innerHTML = list.length
        ? table(
            ['Professional', 'Reason', 'Details', 'Status', 'Reported', 'Actions'],
            list.map(
              (r) => `<tr>
                <td><strong>${esc(r.professional_name || r.business_name || r.professional_id || '—')}</strong></td>
                <td>${esc(r.reason || '—')}</td>
                <td class="small muted">${esc(r.details || '—')}</td>
                <td>${statusBadge(r.status)}</td>
                <td>${esc(fmtDate(r.created_at))}</td>
                <td class="actions">${
                  r.status === 'open'
                    ? `<button class="btn btn-primary btn-sm" data-act="resolve" data-id="${esc(r.id)}">Mark resolved</button>`
                    : '<span class="muted small">—</span>'
                }</td>
              </tr>`,
            ),
          )
        : emptyState({ icon: '🛡️', title: 'No open reports', body: 'Nothing has been reported — the marketplace looks healthy.' });
    } catch (err) {
      if (box?.isConnected) box.innerHTML = alertDanger(err.message);
    }
  };

  wireActions(panelEl, {
    resolve: (btn) => mutate(btn, () => api.patch(`/admin/reports/${btn.dataset.id}`, { status: 'resolved' }), 'Report marked resolved.', fill),
  });
  await fill();
}

/* ==================================================================== AUDIT */

export async function renderAudit() {
  const html = shell(
    'Audit log',
    'The latest 100 administrative actions, as recorded by the server.',
    panel(loadingBlock(320)),
    '/admin/audit',
  );
  return { title: 'Audit log', html, after: setupAudit };
}

async function setupAudit(view) {
  const box = view.querySelector('#admin-panel [data-content]');

  const fill = async () => {
    try {
      const data = await api.get('/admin/audit');
      const list = listOf(data, 'actions', 'audit', 'entries', 'log').slice(0, 100);
      if (box?.isConnected) box.innerHTML = list.length
        ? table(
            ['When', 'Actor', 'Action', 'Entity', 'Entity ID'],
            list.map(
              (a) => `<tr>
                <td><span title="${esc(fmtDate(a.created_at, true))}">${esc(timeAgo(a.created_at) || fmtDate(a.created_at))}</span></td>
                <td>${esc(a.actor_email || '—')}</td>
                <td>${esc(titleCase(a.action || '—'))}</td>
                <td>${esc(titleCase(a.entity || '—'))}</td>
                <td><code>${esc(a.entity_id || '—')}</code></td>
              </tr>`,
            ),
          )
        : emptyState({ icon: '📜', title: 'No audit entries yet', body: 'Admin actions will be recorded here.' });
    } catch (err) {
      if (box?.isConnected) box.innerHTML = alertDanger(err.message);
    }
  };

  await fill();
}

/* ================================================================= SETTINGS */

/** Known settings, with the snake_case key variant the server may use. */
const SETTING_FIELDS = [
  { key: 'siteName', alt: 'site_name', label: 'Site name', type: 'text', placeholder: 'Work FinDoFy' },
  { key: 'tagline', alt: 'tagline', label: 'Tagline', type: 'text', placeholder: 'Find services. Get work done.' },
  { key: 'upiVpa', alt: 'upi_vpa', label: 'UPI VPA (manual payments)', type: 'text', placeholder: 'workfindofy@upi' },
  { key: 'upiName', alt: 'upi_name', label: 'UPI payee name', type: 'text', placeholder: 'Work FinDoFy' },
  { key: 'manualUpiEnabled', alt: 'manual_upi_enabled', label: 'Manual UPI payments enabled', type: 'bool' },
  { key: 'requireApproval', alt: 'require_approval', label: 'New professionals require admin approval', type: 'bool' },
  { key: 'supportEmail', alt: 'support_email', label: 'Support email', type: 'text', placeholder: 'support@workfindofy.in' },
  { key: 'supportPhone', alt: 'support_phone', label: 'Support phone', type: 'text', placeholder: '+91 90000 00000' },
  { key: 'gatewayEnabled', alt: 'gateway_enabled', label: 'Payment gateway enabled', type: 'bool' },
];

const truthy = (value) => value === true || value === 'true' || value === 1 || value === '1' || value === 'yes';

/** Settings responses may be an object or a `[{key,value}]` list. */
function settingsObject(data) {
  if (!data || typeof data !== 'object') return {};
  if (data.settings && typeof data.settings === 'object' && !Array.isArray(data.settings)) return data.settings;
  const rows = Array.isArray(data) ? data : Array.isArray(data.items) ? data.items : null;
  if (rows) return Object.fromEntries(rows.map((row) => [row.key ?? row.name, row.value]));
  return data;
}

export async function renderSettings() {
  const html = shell(
    'Settings',
    'Marketplace-wide configuration — saved values apply everywhere instantly.',
    panel(loadingBlock(420)),
    '/admin/settings',
  );
  return { title: 'Settings', html, after: setupSettings };
}

async function setupSettings(view) {
  const box = view.querySelector('#admin-panel [data-content]');

  const fill = async () => {
    let settings;
    try {
      settings = settingsObject(await api.get('/admin/settings'));
    } catch (err) {
      if (box?.isConnected) box.innerHTML = alertDanger(err.message);
      return;
    }

    // Resolve the actual key the server uses for each known setting.
    const fields = SETTING_FIELDS.map((field) => {
      const actual = Object.prototype.hasOwnProperty.call(settings, field.key)
        ? field.key
        : Object.prototype.hasOwnProperty.call(settings, field.alt)
          ? field.alt
          : field.key;
      return { ...field, actual, value: settings[actual] };
    });

    if (box?.isConnected) box.innerHTML = `<div class="card"><form id="wf-settings" novalidate>
      ${fields
        .map((field) =>
          field.type === 'bool'
            ? `<div class="field"><label class="checkbox">
                <input type="checkbox" name="${esc(field.actual)}" ${truthy(field.value) ? 'checked' : ''} />
                <span>${esc(field.label)}</span>
              </label></div>`
            : `<div class="field">
                <label for="set-${esc(field.actual)}">${esc(field.label)}</label>
                <input class="input" id="set-${esc(field.actual)}" name="${esc(field.actual)}" value="${esc(
                  field.value ?? '',
                )}" placeholder="${esc(field.placeholder || '')}" />
              </div>`,
        )
        .join('')}
      <button class="btn btn-primary" type="submit">Save settings</button>
    </form></div>`;

    const form = box.querySelector('#wf-settings');
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const raw = readForm(form);
      const payload = Object.fromEntries(
        fields.map((field) => [
          field.actual,
          field.type === 'bool'
            ? Boolean(raw[field.actual])
            : String(raw[field.actual] ?? '').trim(),
        ]),
      );
      const button = form.querySelector('button[type=submit]');
      try {
        await withBusy(button, async () => {
          await api.put('/admin/settings', payload);
        });
        toast('Settings saved.');
      } catch (err) {
        toastError(err);
      }
    });
  };

  await fill();
}
