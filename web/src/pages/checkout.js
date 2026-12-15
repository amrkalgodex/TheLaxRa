import QRCode from 'qrcode';
import { api } from '../lib/api.js';
import { esc, money, toast, toastError, emptyState } from '../lib/ui.js';
import { navigate } from '../lib/router.js';
import { isProfessional, refreshSession } from '../lib/state.js';

export async function render(ctx) {
  if (!isProfessional()) {
    return {
      title: 'Choose a plan',
      html: `<div class="page-root"><div class="container section">${emptyState({
        icon: '💼',
        title: 'A professional profile is required',
        body: 'Plans apply to professional accounts. Create your professional profile first, then choose a plan.',
        action: '<a class="btn btn-primary" href="/register?role=professional" data-link>Create professional account</a>',
      })}</div></div>`,
    };
  }

  let plan = null;
  try {
    const { plans } = await api.get('/plans');
    plan = plans.find((p) => p.id === ctx.params.planId) || null;
  } catch {
    plan = null;
  }

  if (!plan) {
    return {
      title: 'Plan not found',
      html: `<div class="page-root"><div class="container section">${emptyState({
        icon: '💳',
        title: 'That plan is not available',
        body: 'It may have been updated by an administrator.',
        action: '<a class="btn btn-primary" href="/plans" data-link>See current plans</a>',
      })}</div></div>`,
    };
  }

  const html = `<div class="page-root">
    <div class="container section">
      <div class="row row-between" style="margin-bottom:20px">
        <div>
          <span class="eyebrow">Checkout</span>
          <h1 style="margin:4px 0 0">${esc(plan.name)}</h1>
        </div>
        <a class="btn btn-ghost btn-sm" href="/plans" data-link>← Change plan</a>
      </div>

      <div class="pay-grid">
        <aside class="card">
          <h3 style="margin-top:0">Order summary</h3>
          <dl class="detail-list">
            <div><dt>Plan</dt><dd>${esc(plan.name)}</dd></div>
            <div><dt>Duration</dt><dd>${esc(String(plan.duration_days))} days</dd></div>
            <div><dt>Amount</dt><dd>${money(plan.price)}</dd></div>
          </dl>
          <ul class="small muted" style="padding-left:18px;margin:14px 0 0;display:grid;gap:6px">
            ${(plan.benefits || []).map((b) => `<li>${esc(b)}</li>`).join('')}
          </ul>
        </aside>

        <section class="card" id="pay-panel">
          <div class="row" style="gap:10px"><span class="spinner"></span> Preparing your payment…</div>
        </section>
      </div>
    </div>
  </div>`;

  return {
    title: `Checkout — ${plan.name}`,
    html,
    async after(view) {
      const root = view.querySelector('.page-root');
      const panel = root.querySelector('#pay-panel');
      let payment;
      let upi;
      try {
        const data = await api.post('/payments', { planId: plan.id, method: 'upi' });
        payment = data.payment;
        upi = data.upi;
      } catch (err) {
        panel.innerHTML = `<div class="alert alert-danger">${esc(err.message)}</div>`;
        return;
      }

      if (payment.status === 'verified') {
        panel.innerHTML = `<div class="alert alert-ok">This plan is already active on your profile.</div>
          <a class="btn btn-primary" href="/dashboard/payments" data-link style="margin-top:14px">Go to payment history</a>`;
        return;
      }

      panel.innerHTML = `
        <h3 style="margin-top:0">Pay ${money(payment.amount)} by UPI</h3>
        <p class="small muted">Scan this QR with any UPI app, or open the payment link on your phone. Then submit the UTR / reference number below so our team can verify it.</p>
        <div class="pay-grid" style="grid-template-columns:220px minmax(0,1fr);gap:18px">
          <div class="qr-box">
            <canvas id="upi-qr" width="200" height="200" aria-label="UPI QR code"></canvas>
            <div class="tiny muted">${esc(upi.vpa)}</div>
          </div>
          <div class="col" style="gap:12px">
            <div class="detail-list">
              <div><dt>Pay to</dt><dd>${esc(upi.name)}</dd></div>
              <div><dt>UPI ID</dt><dd>${esc(upi.vpa)}</dd></div>
              <div><dt>Amount</dt><dd>${money(upi.amount)}</dd></div>
              <div><dt>Reference</dt><dd>${esc(payment.plan_name)}</dd></div>
            </div>
            <a class="btn btn-gold btn-block" href="${esc(upi.link)}">Open UPI app to pay ${money(upi.amount)}</a>
            ${
              upi.gateway_enabled
                ? ''
                : `<p class="tiny muted" style="margin:0">Card / netbanking checkout is not enabled yet. UPI is the supported method — ask the admin to enable a payment gateway once its keys are configured.</p>`
            }
          </div>
        </div>

        <hr style="border:none;border-top:1px solid var(--line);margin:22px 0" />

        <form id="utr-form" novalidate>
          <div class="field">
            <label for="utr">UPI reference / UTR number</label>
            <input class="input" id="utr" name="utr" placeholder="e.g. 412345678901" autocomplete="off" required />
            <span class="hint">You'll find this in your UPI app's payment history. It is verified against our bank records — a UTR alone does not activate the plan.</span>
          </div>
          <div class="alert alert-danger" data-error hidden></div>
          <button class="btn btn-primary" type="submit">Submit for verification</button>
        </form>`;

      try {
        await QRCode.toCanvas(root.querySelector('#upi-qr'), upi.qr_payload, { width: 200, margin: 1, color: { dark: '#14101f', light: '#ffffff' } });
      } catch {
        root.querySelector('.qr-box')?.insertAdjacentHTML('beforeend', '<p class="tiny muted">QR unavailable — use the payment link above.</p>');
      }

      const form = root.querySelector('#utr-form');
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const errorBox = form.querySelector('[data-error]');
        const button = form.querySelector('button[type=submit]');
        errorBox.hidden = true;
        button.disabled = true;
        button.innerHTML = '<span class="spinner"></span> Submitting…';
        try {
          await api.post(`/payments/${payment.id}/utr`, { utr: form.utr.value.trim() });
          await refreshSession();
          toast('UTR submitted. Our team will verify your payment shortly.');
          navigate('/dashboard/payments');
        } catch (err) {
          errorBox.hidden = false;
          errorBox.textContent = err.message;
          button.disabled = false;
          button.textContent = 'Submit for verification';
        }
      });
    },
  };
}
