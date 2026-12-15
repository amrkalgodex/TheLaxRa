import { api } from '../lib/api.js';
import { esc, clearErrors, fieldError, withBusy, toast } from '../lib/ui.js';
import { loadSession, state } from '../lib/state.js';
import { navigate } from '../lib/router.js';

const ASIDE = (title, points) => `<aside class="auth-aside">
  <span class="eyebrow" style="color:rgba(255,255,255,.8)">Work FinDoFy</span>
  <h2>${esc(title)}</h2>
  <p>Find services. Connect professionals. Get work done — across every state and district in India.</p>
  <ul>${points.map((p) => `<li><span>✓</span><span>${esc(p)}</span></li>`).join('')}</ul>
</aside>`;

function nextPath(ctx) {
  const next = ctx.query.next || '';
  return next.startsWith('/') ? next : '';
}

export async function renderLogin(ctx) {
  const html = `<div class="page-root">
    <div class="auth-wrap">
      ${ASIDE('Welcome back.', [
        'One account for customers and professionals',
        'Your saved professionals and inquiries stay in sync',
        'Secure session — no passwords are ever stored in the browser',
      ])}
      <div class="auth-main">
        <div class="auth-card">
          <h1>Sign in</h1>
          <p class="muted">Use the email and password you registered with.</p>
          <form id="login-form" novalidate>
            <div class="field">
              <label for="email">Email address</label>
              <input class="input" id="email" name="email" type="email" autocomplete="email" required />
            </div>
            <div class="field">
              <label for="password">Password</label>
              <input class="input" id="password" name="password" type="password" autocomplete="current-password" required />
            </div>
            <div class="alert alert-danger" data-error hidden></div>
            <button class="btn btn-primary btn-block btn-lg" type="submit">Sign in</button>
          </form>
          <p class="small muted" style="margin-top:18px">
            New to Work FinDoFy? <a href="/register" data-link>Create an account</a>
          </p>
        </div>
      </div>
    </div>
  </div>`;

  return {
    title: 'Sign in',
    html,
    after(view) {
      const root = view.querySelector('.page-root');
      const form = root.querySelector('#login-form');
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        clearErrors(form);
        const errorBox = form.querySelector('[data-error]');
        errorBox.hidden = true;
        const { email, password } = Object.fromEntries(new FormData(form));
        try {
          await withBusy(form.querySelector('button[type=submit]'), () => api.post('/auth/login', { email, password }), 'Signing in…');
          await loadSession();
          toast('Welcome back.');
          navigate(nextPath(ctx) || (state.user?.role === 'admin' ? '/admin' : '/dashboard'), { replace: true });
        } catch (err) {
          errorBox.hidden = false;
          errorBox.textContent = err.message;
        }
      });
    },
  };
}

export async function renderRegister(ctx) {
  const role = ctx.query.role === 'professional' ? 'professional' : 'customer';

  const html = `<div class="page-root">
    <div class="auth-wrap">
      ${ASIDE('Join Work FinDoFy.', [
        'Free customer account with saved professionals',
        'Professional profiles appear in All-India search after approval',
        'Inquiries, payments and dashboards in one place',
      ])}
      <div class="auth-main">
        <div class="auth-card">
          <h1>Create your account</h1>
          <p class="muted">Choose how you want to use Work FinDoFy.</p>
          <div class="role-toggle" role="tablist" aria-label="Account type">
            <button type="button" data-role="customer" class="${role === 'customer' ? 'on' : ''}">I need a service</button>
            <button type="button" data-role="professional" class="${role === 'professional' ? 'on' : ''}">I provide services</button>
          </div>
          <form id="register-form" novalidate>
            <input type="hidden" name="role" value="${role}" />
            <div class="field">
              <label for="fullName">Full name</label>
              <input class="input" id="fullName" name="fullName" autocomplete="name" required />
            </div>
            <div class="field">
              <label for="email">Email address</label>
              <input class="input" id="email" name="email" type="email" autocomplete="email" required />
            </div>
            <div class="field">
              <label for="mobile">Mobile number</label>
              <input class="input" id="mobile" name="mobile" inputmode="numeric" autocomplete="tel" placeholder="10-digit mobile" required />
              <span class="hint">Used by customers to reach you — never shown publicly without your consent.</span>
            </div>
            <div class="field">
              <label for="password">Password</label>
              <input class="input" id="password" name="password" type="password" autocomplete="new-password" minlength="8" required />
              <span class="hint">At least 8 characters.</span>
            </div>
            <div class="alert alert-danger" data-error hidden></div>
            <button class="btn btn-primary btn-block btn-lg" type="submit">Create account</button>
          </form>
          <p class="small muted" style="margin-top:18px">
            Already registered? <a href="/login" data-link>Sign in</a>
          </p>
        </div>
      </div>
    </div>
  </div>`;

  return {
    title: 'Create your account',
    html,
    after(view) {
      const root = view.querySelector('.page-root');
      const form = root.querySelector('#register-form');
      const roleInput = form.querySelector('input[name=role]');

      root.querySelectorAll('[data-role]').forEach((button) => {
        button.addEventListener('click', () => {
          root.querySelectorAll('[data-role]').forEach((b) => b.classList.toggle('on', b === button));
          roleInput.value = button.dataset.role;
        });
      });

      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        clearErrors(form);
        const errorBox = form.querySelector('[data-error]');
        errorBox.hidden = true;
        const values = Object.fromEntries(new FormData(form));

        if (!values.fullName || values.fullName.trim().length < 2) return fieldError(form, 'fullName', 'Please enter your full name.');
        if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(values.email)) return fieldError(form, 'email', 'Enter a valid email address.');
        if (!/^[6-9]\d{9}$/.test(values.mobile.replace(/\s+/g, ''))) return fieldError(form, 'mobile', 'Enter a valid 10-digit mobile number.');
        if (values.password.length < 8) return fieldError(form, 'password', 'Password must be at least 8 characters.');

        try {
          await withBusy(form.querySelector('button[type=submit]'), () => api.post('/auth/register', values), 'Creating account…');
          await loadSession();
          toast('Account created. Welcome to Work FinDoFy!');
          navigate(values.role === 'professional' ? '/dashboard/profile' : '/search', { replace: true });
        } catch (err) {
          errorBox.hidden = false;
          errorBox.textContent = err.message;
        }
      });
    },
  };
}
