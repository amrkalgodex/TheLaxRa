import { api } from '../lib/api.js';
import { esc, initials, openContact, openInquiry, toggleFavorite, toast, toastError, confirmDialog, fmtDate, emptyState } from '../lib/ui.js';
import { state } from '../lib/state.js';

export async function render(ctx) {
  let data;
  try {
    data = await api.get(`/professionals/${encodeURIComponent(ctx.params.id)}`);
  } catch (err) {
    return {
      title: 'Profile not found',
      html: `<div class="page-root"><div class="container section">${emptyState({
        icon: '🔎',
        title: 'Profile not available',
        body: err.message,
        action: '<a class="btn btn-primary" href="/search" data-link>Browse professionals</a>',
      })}</div></div>`,
    };
  }

  const p = data.professional;
  const favorited = Boolean(p.is_favorited);
  const location = [p.locality, p.city, p.district, p.state].filter(Boolean).join(', ');
  const isOwner = data.is_owner;

  const html = `<div class="page-root">
    <section class="profile-hero">
      <div class="container profile-top">
        <div class="avatar avatar-lg">
          ${p.profile_image ? `<img src="${esc(p.profile_image)}" alt="${esc(p.full_name)}" />` : esc(initials(p.full_name))}
        </div>
        <div>
          <div class="row" style="gap:8px;margin-bottom:6px">
            ${p.is_verified ? '<span class="badge badge-verified">✓ Verified professional</span>' : '<span class="badge">Listed professional</span>'}
            ${p.payment_status === 'paid' ? '<span class="badge badge-gold">Paid member</span>' : ''}
            ${p.approval_status !== 'approved' ? `<span class="badge badge-warn">${esc(p.approval_status)}</span>` : ''}
          </div>
          <h1>${esc(p.business_name || p.full_name)}</h1>
          <p class="muted" style="margin:0">
            ${esc(p.profession || p.service_category || '')}
            ${location ? ` · 📍 ${esc(location)}` : ''}
            ${p.experience ? ` · ${p.experience} yrs experience` : ''}
          </p>
        </div>
        <div class="profile-actions">
          ${
            isOwner
              ? `<a class="btn btn-primary" href="/dashboard/profile" data-link>Edit my profile</a>`
              : `<button class="btn btn-primary" data-contact="${esc(p.id)}">Contact</button>
                 <button class="btn btn-ghost" data-inquiry="${esc(p.id)}">Send inquiry</button>
                 <button class="btn btn-ghost" data-fav="${esc(p.id)}">${favorited ? '♥ Saved' : '♡ Save'}</button>`
          }
        </div>
      </div>
    </section>

    <div class="container profile-grid">
      <div class="col" style="gap:20px">
        <section class="card">
          <h2 style="font-size:1.2rem">About</h2>
          <p style="white-space:pre-wrap;margin:0">${esc(p.description || 'This professional has not added a description yet.')}</p>
        </section>

        <section class="card">
          <h2 style="font-size:1.2rem">Services offered</h2>
          <div class="row" style="gap:8px">
            ${(p.services || []).length ? p.services.map((s) => `<span class="chip chip-brand">${esc(s)}</span>`).join('') : '<span class="muted small">No services listed yet.</span>'}
          </div>
          ${
            (p.skills || []).length
              ? `<h3 style="font-size:0.95rem;margin:20px 0 8px">Skills</h3>
                 <div class="row" style="gap:8px">${p.skills.map((s) => `<span class="chip">${esc(s)}</span>`).join('')}</div>`
              : ''
          }
          ${
            (p.service_areas || []).length
              ? `<h3 style="font-size:0.95rem;margin:20px 0 8px">Service areas</h3>
                 <div class="row" style="gap:8px">${p.service_areas.map((s) => `<span class="chip chip-ghost">${esc(s)}</span>`).join('')}</div>`
              : ''
          }
        </section>

        ${
          (p.gallery_images || []).length
            ? `<section class="card">
                <h2 style="font-size:1.2rem">Work gallery</h2>
                <div class="gallery">
                  ${p.gallery_images
                    .map((src) => `<a href="${esc(src)}" target="_blank" rel="noopener"><img src="${esc(src)}" alt="Work sample from ${esc(p.business_name || p.full_name)}" loading="lazy" /></a>`)
                    .join('')}
                </div>
              </section>`
            : ''
        }

        <section class="card">
          <h2 style="font-size:1.2rem">Safety &amp; reporting</h2>
          <p class="small muted">Contact details are shared only with signed-in customers. If this listing looks fraudulent, report it and our admin team will review it.</p>
          <button class="btn btn-ghost btn-sm" id="report-btn">⚠️ Report this listing</button>
        </section>
      </div>

      <aside class="col" style="gap:16px">
        <section class="card">
          <h3 style="margin-top:0">Contact &amp; location</h3>
          <dl class="detail-list">
            <div><dt>Location</dt><dd>${esc(location || 'India')}</dd></div>
            <div><dt>Experience</dt><dd>${esc(String(p.experience || 0))} years</dd></div>
            <div><dt>Category</dt><dd>${esc(p.service_category || '—')}</dd></div>
            <div><dt>Member since</dt><dd>${esc(fmtDate(p.created_at))}</dd></div>
            <div><dt>Profile ID</dt><dd>${esc(p.professional_id || '')}</dd></div>
          </dl>
          ${
            isOwner
              ? ''
              : `<div class="col" style="gap:8px;margin-top:16px">
                   <button class="btn btn-primary btn-block" data-contact="${esc(p.id)}">📞 Show contact details</button>
                   <button class="btn btn-ghost btn-block" data-inquiry="${esc(p.id)}">✉️ Send an inquiry</button>
                 </div>`
          }
        </section>
        <section class="card">
          <h3 style="margin-top:0">Why Work FinDoFy</h3>
          <ul class="small muted" style="padding-left:18px;margin:0;display:grid;gap:8px">
            <li>Profiles go live the moment they are saved and can be reviewed by our admin team.</li>
            <li>Every contact request is logged so professionals can follow up.</li>
            <li>Payments and private details are never shown publicly.</li>
          </ul>
        </section>
      </aside>
    </div>
  </div>`;

  return {
    title: p.business_name || p.full_name,
    html,
    after(view) {
      const root = view.querySelector('.page-root');
      root.addEventListener('click', async (event) => {
        const contact = event.target.closest('[data-contact]');
        if (contact) return openContact(p);
        const inquiry = event.target.closest('[data-inquiry]');
        if (inquiry) return openInquiry(p);
        const fav = event.target.closest('[data-fav]');
        if (fav) return toggleFavorite(p.id, fav);
        const report = event.target.closest('#report-btn');
        if (report) {
          if (!state.user) {
            toast('Sign in to report a listing.', 'error');
            return;
          }
          const ok = await confirmDialog({
            title: 'Report this listing',
            body: 'Our admin team will review this profile. Do you want to continue?',
            confirmText: 'Submit report',
            danger: true,
          });
          if (!ok) return;
          try {
            await api.post('/reports', { professionalId: p.id, reason: 'Suspicious or incorrect listing' });
            toast('Report submitted — thank you for helping keep Work FinDoFy safe.');
          } catch (err) {
            toastError(err);
          }
        }
      });
    },
  };
}
