import { route, setNotFound, beforeEach, navigate, start } from './lib/router.js';
import { state, loadSession, loadCategories, isAdmin, isSignedIn, toggleTheme, currentTheme, onChange } from './lib/state.js';
import { esc, initials } from './lib/ui.js';

import * as home from './pages/home.js';
import * as search from './pages/search.js';
import * as professional from './pages/professional.js';
import * as auth from './pages/auth.js';
import * as plans from './pages/plans.js';
import * as help from './pages/help.js';
import * as checkout from './pages/checkout.js';
import * as dashboard from './pages/dashboard.js';
import * as admin from './pages/admin.js';
import * as notFound from './pages/notfound.js';

/* --------------------------------------------------------------------- shell */
const NAV = [
  { href: '/', label: 'Home', key: '/' },
  { href: '/search', label: 'Find professionals', key: '/search' },
  { href: '/plans', label: 'For professionals', key: '/plans' },
  { href: '/help', label: 'Help', key: '/help' },
];

function dashboardHref() {
  if (isAdmin()) return '/admin';
  return '/dashboard';
}

function authActions() {
  if (!isSignedIn()) {
    return `<a class="btn btn-ghost btn-sm" href="/login" data-link>Sign in</a>
      <a class="btn btn-primary btn-sm" href="/register" data-link><span>Join free</span></a>`;
  }
  return `
    <a class="btn btn-ghost btn-sm" href="/dashboard/notifications" data-link title="Notifications" aria-label="Notifications">
      🔔${state.unread ? `<span class="badge badge-danger" style="margin-left:4px">${state.unread}</span>` : ''}
    </a>
    <a class="btn btn-primary btn-sm" href="${dashboardHref()}" data-link>
      <span class="label">${esc(state.user.full_name.split(' ')[0] || 'Dashboard')}</span>
    </a>`;
}

function renderChrome() {
  const app = document.getElementById('app');
  if (!app.querySelector('.topbar')) {
    app.innerHTML = `
      <header class="topbar">
        <div class="container topbar-inner">
          <a class="brand" href="/" data-link>
            <span class="brand-mark">WF</span>
            <span class="brand-text"><strong>Work</strong><span>FinDoFy</span></span>
          </a>
          <button class="burger" id="burger" aria-label="Menu" aria-expanded="false">☰</button>
          <nav class="nav" id="nav">
            ${NAV.map((n) => `<a href="${n.href}" data-link data-nav="${n.key}">${n.label}</a>`).join('')}
          </nav>
          <div class="topbar-actions" id="topbar-actions"></div>
        </div>
      </header>
      <main id="view"></main>
      <footer class="footer">
        <div class="container">
          <div class="footer-grid">
            <div>
              <a class="brand" href="/" data-link>
                <span class="brand-mark">WF</span>
                <span class="brand-text"><strong>Work</strong><span>FinDoFy</span></span>
              </a>
              <p class="muted small" style="margin-top:12px;max-width:34ch">
                Find services. Connect professionals. Get work done — across every state and district in India.
              </p>
            </div>
            <div>
              <h4>Discover</h4>
              <ul>
                <li><a href="/search" data-link>All professionals</a></li>
                <li><a href="/search?q=plumber" data-link>Plumbers</a></li>
                <li><a href="/search?q=electrician" data-link>Electricians</a></li>
                <li><a href="/search?q=pvc%20panel" data-link>PVC panel fitters</a></li>
              </ul>
            </div>
            <div>
              <h4>For professionals</h4>
              <ul>
                <li><a href="/register?role=professional" data-link>Create a profile</a></li>
                <li><a href="/plans" data-link>Plans &amp; pricing</a></li>
                <li><a href="/dashboard" data-link>Professional dashboard</a></li>
              </ul>
            </div>
            <div>
              <h4>Company</h4>
              <ul>
                <li><a href="/help" data-link>Help &amp; support</a></li>
                <li><a href="/help#privacy" data-link>Privacy &amp; security</a></li>
                <li><a href="/help#terms" data-link>Terms of use</a></li>
              </ul>
            </div>
          </div>
          <div class="footer-bottom">
            <span>© ${new Date().getFullYear()} Work FinDoFy. Built for professionals across India.</span>
            <span class="row" style="gap:8px">
              <button class="btn btn-ghost btn-sm" id="theme-toggle" aria-label="Toggle dark mode">${currentTheme() === 'dark' ? '☀️ Light mode' : '🌙 Dark mode'}</button>
            </span>
          </div>
        </div>
      </footer>`;
    app.querySelector('#burger').addEventListener('click', () => {
      const nav = app.querySelector('#nav');
      const open = nav.classList.toggle('open');
      app.querySelector('#burger').setAttribute('aria-expanded', String(open));
    });
    app.querySelector('#theme-toggle').addEventListener('click', () => {
      toggleTheme();
      app.querySelector('#theme-toggle').textContent = currentTheme() === 'dark' ? '☀️ Light mode' : '🌙 Dark mode';
    });
    app.querySelector('#nav').addEventListener('click', () => app.querySelector('#nav').classList.remove('open'));
  }
  app.querySelector('#topbar-actions').innerHTML = authActions();
}

/* -------------------------------------------------------------------- routes */
route('/', home.render);
route('/search', search.render);
route('/p/:id', professional.render);
route('/login', auth.renderLogin);
route('/register', auth.renderRegister);
route('/plans', plans.render);
route('/help', help.render);
route('/checkout/:planId', checkout.render);

route('/dashboard', dashboard.renderOverview);
route('/dashboard/profile', dashboard.renderProfile);
route('/dashboard/services', dashboard.renderProfile);
route('/dashboard/inquiries', dashboard.renderInquiries);
route('/dashboard/payments', dashboard.renderPayments);
route('/dashboard/verification', dashboard.renderVerification);
route('/dashboard/notifications', dashboard.renderNotifications);
route('/dashboard/settings', dashboard.renderSettings);
route('/dashboard/favorites', dashboard.renderFavorites);
route('/dashboard/history', dashboard.renderHistory);

route('/admin', admin.renderOverview);
route('/admin/professionals', admin.renderProfessionals);
route('/admin/payments', admin.renderPayments);
route('/admin/categories', admin.renderCategories);
route('/admin/plans', admin.renderPlans);
route('/admin/users', admin.renderUsers);
route('/admin/reports', admin.renderReports);
route('/admin/settings', admin.renderSettings);
route('/admin/audit', admin.renderAudit);

setNotFound(notFound.render);

/* -------------------------------------------------------------------- guards */
beforeEach((ctx) => {
  if (ctx.path.startsWith('/admin') && !isAdmin()) {
    return isSignedIn() ? '/dashboard' : `/login?next=${encodeURIComponent(ctx.path)}`;
  }
  if (ctx.path.startsWith('/dashboard') && !isSignedIn()) {
    return `/login?next=${encodeURIComponent(ctx.path)}`;
  }
  if ((ctx.path === '/login' || ctx.path === '/register') && isSignedIn()) {
    return dashboardHref();
  }
  return null;
});

/* ---------------------------------------------------------------------- boot */
onChange(() => {
  renderChrome();
});

(async function boot() {
  renderChrome();
  await loadSession();
  renderChrome();
  loadCategories();
  start();
})();
