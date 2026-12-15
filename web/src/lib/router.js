const routes = [];
let notFoundHandler = null;
let current = null;
const beforeHooks = [];

export function route(pattern, handler) {
  const parts = pattern.split('/').filter(Boolean);
  routes.push({ pattern, parts, handler });
}

export function setNotFound(handler) {
  notFoundHandler = handler;
}

export function beforeEach(fn) {
  beforeHooks.push(fn);
}

function match(pathname) {
  const parts = pathname.split('/').filter(Boolean);
  for (const r of routes) {
    if (r.parts.length !== parts.length) continue;
    const params = {};
    let ok = true;
    for (let i = 0; i < r.parts.length; i++) {
      const p = r.parts[i];
      if (p.startsWith(':')) params[p.slice(1)] = decodeURIComponent(parts[i]);
      else if (p !== parts[i]) {
        ok = false;
        break;
      }
    }
    if (ok) return { handler: r.handler, params, pattern: r.pattern };
  }
  return null;
}

export function navigate(path, { replace = false } = {}) {
  if (path === location.pathname + location.search) return render();
  history[replace ? 'replaceState' : 'pushState']({}, '', path);
  render();
}

export function pathWithQuery(path, query = {}) {
  const params = new URLSearchParams();
  Object.entries(query).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') params.set(k, v);
  });
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

export function query() {
  return Object.fromEntries(new URLSearchParams(location.search));
}

export async function render() {
  const view = document.getElementById('view');
  if (!view) return;
  const found = match(location.pathname);
  const ctx = { params: found?.params || {}, query: query(), path: location.pathname, view };

  for (const hook of beforeHooks) {
    const redirect = await hook(ctx);
    if (redirect) return navigate(redirect, { replace: true });
  }

  current = found?.pattern || '404';
  document.querySelectorAll('[data-nav]').forEach((a) => {
    a.classList.toggle('on', a.dataset.nav === current);
  });

  const handler = found?.handler || notFoundHandler;
  if (!handler) return;
  try {
    const result = await handler(ctx);
    if (result === false) return; // handler navigated itself
    if (result?.html !== undefined) {
      view.innerHTML = result.html;
      if (result.title) document.title = `${result.title} · Work FinDoFy`;
      result.after?.(view, ctx);
    }
  } catch (err) {
    console.error('[router]', err);
    view.innerHTML = `<div class="container section"><div class="alert alert-danger">${escapeHtml(
      err?.message || 'This page could not be loaded.',
    )}</div></div>`;
  }
  window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
}

export function start() {
  document.addEventListener('click', (event) => {
    const link = event.target.closest('a[data-link]');
    if (!link) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    const url = new URL(link.href, location.origin);
    if (url.origin !== location.origin) return;
    event.preventDefault();
    navigate(url.pathname + url.search);
  });
  window.addEventListener('popstate', render);
  render();
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
