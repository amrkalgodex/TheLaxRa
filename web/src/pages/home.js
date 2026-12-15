import { api } from '../lib/api.js';
import { esc, proCard, skeletons, wireCardActions, emptyState } from '../lib/ui.js';
import { searchBarMarkup, wireSearchBar } from '../lib/searchbar.js';
import { state } from '../lib/state.js';

const STEPS = [
  ['Search any service', 'Describe the work in Hindi, English or a mix — our search understands synonyms, spelling mistakes and plurals.'],
  ['Compare professionals', 'See services, experience, service area and verification status side by side.'],
  ['Connect directly', 'Call, WhatsApp or send an inquiry. The professional is notified instantly.'],
];

export async function render() {
  let data = null;
  let failed = false;
  try {
    data = await api.get('/home');
  } catch {
    failed = true;
  }

  const categories = data?.trending_categories || [];
  const recommended = data?.recommended || [];
  const recent = data?.recent || [];
  const popular = data?.popular_services || [];
  const totals = data?.totals || { professionals: 0, states: 0, categories: 0 };
  const byId = Object.fromEntries([...recommended, ...recent].map((p) => [p.id, p]));

  const html = `<div class="page-root">
    <section class="hero">
      <div class="container hero-inner">
        <span class="eyebrow">🇮🇳 All-India professional services marketplace</span>
        <h1>Find the right professional, <em>anywhere in India</em>.</h1>
        <p class="lede">Work FinDoFy connects you with verified plumbers, electricians, contractors, PVC panel fitters, marble and granite specialists, tent services and hundreds of other trades — search in Hindi or English and get work done.</p>
        ${searchBarMarkup()}
        <div class="hero-stats">
          <div><strong>${totals.professionals ?? 0}</strong><span>Professionals listed</span></div>
          <div><strong>${totals.states ?? 0}</strong><span>States covered</span></div>
          <div><strong>${totals.categories ?? 0}</strong><span>Service categories</span></div>
        </div>
        <div class="row" style="gap:8px">
          <span class="small muted">Popular:</span>
          ${['Plumber', 'Electrician', 'PVC Panel', 'Tiles Contractor', 'CCTV Installation', 'Wedding Tent']
            .map((t) => `<a class="chip chip-ghost" href="/search?q=${encodeURIComponent(t)}" data-link>${t}</a>`)
            .join('')}
        </div>
      </div>
    </section>

    <section class="section">
      <div class="container">
        <div class="section-head">
          <div>
            <span class="eyebrow">Browse by trade</span>
            <h2>Every service, one marketplace</h2>
            <p>Categories are managed by our team and grow with the professionals who join.</p>
          </div>
          <a class="btn btn-ghost btn-sm" href="/search" data-link>View all professionals →</a>
        </div>
        ${
          categories.length
            ? `<div class="cat-grid">${categories
                .map(
                  (c) => `<a class="cat-card" href="/search?q=${encodeURIComponent(c.name)}" data-link>
                    <span class="cat-icon">${esc(c.icon || '✨')}</span>
                    <strong>${esc(c.name)}</strong>
                    <span>${c.professional_count} professional${c.professional_count === 1 ? '' : 's'}</span>
                  </a>`,
                )
                .join('')}</div>`
            : skeletons(4)
        }
      </div>
    </section>

    <section class="section" style="background:var(--surface);border-block:1px solid var(--line)">
      <div class="container">
        <div class="section-head">
          <div>
            <span class="eyebrow">${state.user ? 'Picked for you' : 'Recommended'}</span>
            <h2>${recommended.length && recommended[0]?.match_reason ? 'Because of your recent searches' : 'Top professionals right now'}</h2>
            <p>Ranked by relevance, verification and customer activity — never random.</p>
          </div>
          <a class="btn btn-ghost btn-sm" href="/search" data-link>See more →</a>
        </div>
        ${
          recommended.length
            ? `<div class="grid grid-3">${recommended.slice(0, 6).map((p) => proCard(p)).join('')}</div>`
            : failed
              ? `<div class="alert alert-danger">We could not load professionals right now. Please refresh.</div>`
              : emptyState({
                  icon: '🧰',
                  title: 'No professionals listed yet',
                  body: 'Be the first professional on Work FinDoFy — your profile will appear here once approved.',
                  action: '<a class="btn btn-primary" href="/register?role=professional" data-link>Create a professional profile</a>',
                })
        }
      </div>
    </section>

    ${
      recent.length
        ? `<section class="section">
            <div class="container">
              <div class="section-head">
                <div>
                  <span class="eyebrow">Newly joined</span>
                  <h2>Recently added professionals</h2>
                  <p>Fresh listings from across India, reviewed by our admin team before publishing.</p>
                </div>
              </div>
              <div class="grid grid-3">${recent.slice(0, 3).map((p) => proCard(p)).join('')}</div>
            </div>
          </section>`
        : ''
    }

    <section class="section">
      <div class="container">
        <div class="section-head"><div><span class="eyebrow">How it works</span><h2>From search to site visit in three steps</h2></div></div>
        <div class="grid grid-3">
          ${STEPS.map(
            ([title, body], i) => `<div class="card card-hover">
              <div class="row" style="gap:10px;margin-bottom:10px">
                <span class="badge badge-brand" style="background:var(--grad-brand);color:#fff">${i + 1}</span>
                <h3 style="margin:0">${esc(title)}</h3>
              </div>
              <p class="muted small" style="margin:0">${esc(body)}</p>
            </div>`,
          ).join('')}
        </div>
      </div>
    </section>

    ${
      popular.length
        ? `<section class="section-tight">
            <div class="container">
              <div class="card" style="display:grid;gap:14px">
                <div class="row row-between">
                  <h3 style="margin:0">Popular services this week</h3>
                  <span class="small muted">Updated from live listings</span>
                </div>
                <div class="row" style="gap:8px">
                  ${popular.map((s) => `<a class="chip" href="/search?q=${encodeURIComponent(s)}" data-link>${esc(s)}</a>`).join('')}
                </div>
              </div>
            </div>
          </section>`
        : ''
    }

    <section class="section">
      <div class="container">
        <div class="card" style="background:var(--grad-brand);border:none;color:#fff;display:grid;gap:16px;padding:38px">
          <h2 style="color:#fff;margin:0;max-width:22ch">Are you a professional? Get discovered across India.</h2>
          <p style="color:rgba(255,255,255,.86);max-width:56ch;margin:0">
            Create a verified profile, list your services and receive customer inquiries directly. Registration is free to start — upgrade any time for priority placement.
          </p>
          <div class="row">
            <a class="btn btn-gold btn-lg" href="/register?role=professional" data-link>Create professional profile</a>
            <a class="btn btn-ghost btn-lg" style="color:#fff;border-color:rgba(255,255,255,.5)" href="/plans" data-link>See plans</a>
          </div>
        </div>
      </div>
    </section>
  </div>`;

  return {
    title: 'Find Services. Connect Professionals. Get Work Done.',
    html,
    after(view) {
      const root = view.querySelector('.page-root');
      wireSearchBar(root);
      wireCardActions(root, byId);
    },
  };
}
