import { api } from '../lib/api.js';
import { esc, money, skeletons } from '../lib/ui.js';
import { state, isProfessional } from '../lib/state.js';

export async function render() {
  let plans = [];
  try {
    plans = (await api.get('/plans')).plans || [];
  } catch {
    plans = [];
  }

  const cta = (plan) => {
    if (isProfessional()) return `<a class="btn btn-primary btn-block" href="/checkout/${esc(plan.id)}" data-link>Choose ${esc(plan.name)}</a>`;
    if (state.user) return `<a class="btn btn-ghost btn-block" href="/dashboard/profile" data-link>Create a professional profile first</a>`;
    return `<a class="btn btn-primary btn-block" href="/register?role=professional" data-link>Create professional account</a>`;
  };

  const html = `<div class="page-root">
    <section class="hero" style="padding:56px 0">
      <div class="container hero-inner" style="max-width:760px">
        <span class="eyebrow">For professionals</span>
        <h1>Get discovered by customers <em>across India</em>.</h1>
        <p class="lede">Create your profile, list your services and start receiving inquiries. Plans are managed by the Work FinDoFy admin team and can change at any time.</p>
      </div>
    </section>

    <section class="section">
      <div class="container">
        <div class="section-head">
          <div>
            <span class="eyebrow">Plans</span>
            <h2>Simple, transparent pricing</h2>
            <p>Every plan is billed for the duration shown. Payments are verified by our team before your plan activates.</p>
          </div>
        </div>
        ${
          plans.length
            ? `<div class="plan-grid">
                ${plans
                  .map(
                    (plan, i) => `<article class="plan-card ${i === 1 ? 'featured' : ''}">
                      <div class="row row-between">
                        <strong style="font-size:1.05rem">${esc(plan.name)}</strong>
                        ${i === 1 ? '<span class="badge">Most popular</span>' : ''}
                      </div>
                      <div class="plan-price">${money(plan.price)} <small>/ ${esc(String(plan.duration_days))} days</small></div>
                      <ul>${(plan.benefits || []).map((b) => `<li>${esc(b)}</li>`).join('')}</ul>
                      ${cta(plan)}
                    </article>`,
                  )
                  .join('')}
              </div>`
            : skeletons(3)
        }
        <div class="alert alert-info" style="margin-top:24px">
          <span>💡</span>
          <span>Registration and profile creation are always free. A plan unlocks verification, priority placement and premium visibility — you can pay by UPI and submit your UTR for verification.</span>
        </div>
      </div>
    </section>

    <section class="section-tight">
      <div class="container">
        <div class="grid grid-3">
          ${[
            ['Approved profiles only', 'Every profile is reviewed by an admin before it appears in search, so customers see real, accountable professionals.'],
            ['One central database', 'Your profile lives on the server, not in a browser. Log in from any device and your listing is exactly the same.'],
            ['Inquiries you can act on', 'See every inquiry and contact request with customer details in your dashboard, plus profile views and search appearances.'],
          ]
            .map(
              ([title, body]) => `<div class="card">
                <h3 style="margin-top:0">${esc(title)}</h3>
                <p class="muted small" style="margin:0">${esc(body)}</p>
              </div>`,
            )
            .join('')}
        </div>
      </div>
    </section>
  </div>`;

  return { title: 'Plans & pricing', html };
}
