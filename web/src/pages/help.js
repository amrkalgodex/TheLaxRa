import { esc } from '../lib/ui.js';

const FAQ = [
  [
    'How does search work?',
    'Type any service in English, Hindi or a mix — “plumber”, “प्लंबर”, “PVC panel”, “टाइल”. The search engine expands synonyms, handles plurals and tolerates small spelling mistakes, then ranks exact service matches first.',
  ],
  [
    'Are the professionals verified?',
    'Every profile is reviewed by our admin team before publishing. Professionals who complete a paid plan also carry a verified badge. Always confirm scope and pricing directly with the professional.',
  ],
  [
    'How do professionals pay?',
    'Choose a plan in your dashboard, pay the shown amount to the Work FinDoFy UPI ID, then submit the UTR / reference number. Our team verifies the payment against our records — a screenshot or UTR alone never activates a plan.',
  ],
  [
    'Can I use Work FinDoFy on my phone?',
    'Yes. The site is fully responsive and can be installed on Android from the browser menu (“Add to Home screen”). It uses the same account and the same data as the website.',
  ],
  [
    'How do I contact a professional?',
    'Sign in, open a profile and tap Contact to reveal the phone and WhatsApp options, or send an inquiry directly from the profile. Every request is logged so the professional can follow up.',
  ],
  [
    'How do I report a listing?',
    'Open the profile and use “Report this listing”. Our admins review every report and can suspend or remove a listing.',
  ],
];

export async function render() {
  const html = `<div class="page-root">
    <section class="page-head">
      <div class="container">
        <span class="eyebrow">Help &amp; support</span>
        <h1>We're here to help</h1>
        <p class="muted" style="max-width:64ch">Answers about searching, professional accounts, payments and privacy — plus how to reach our team.</p>
      </div>
    </section>

    <section class="section-tight">
      <div class="container">
        <div class="grid grid-2">
          <div class="card">
            <h3 style="margin-top:0">Contact support</h3>
            <p class="muted small">Our team replies during business hours (IST).</p>
            <dl class="detail-list">
              <div><dt>Email</dt><dd><a href="mailto:support@workfindofy.in">support@workfindofy.in</a></dd></div>
              <div><dt>Phone</dt><dd>+91 90000 00000</dd></div>
            </dl>
            <p class="tiny muted" style="margin-bottom:0">Support details are configurable from the admin dashboard.</p>
          </div>
          <div class="card">
            <h3 style="margin-top:0">For professionals</h3>
            <ul class="small muted" style="padding-left:18px;margin:0;display:grid;gap:8px">
              <li>Complete every profile field — complete profiles rank higher.</li>
              <li>Keep services and service areas accurate so search matches you.</li>
              <li>Respond to inquiries quickly; response activity builds trust.</li>
              <li>Submit payment UTRs promptly so your plan activates faster.</li>
            </ul>
          </div>
        </div>
      </div>
    </section>

    <section class="section-tight" id="faq">
      <div class="container">
        <h2>Frequently asked questions</h2>
        <div class="col" style="gap:10px;margin-top:16px">
          ${FAQ.map(
            ([q, a]) => `<details class="card" style="padding:18px">
              <summary style="cursor:pointer;font-weight:650">${esc(q)}</summary>
              <p class="muted small" style="margin:12px 0 0">${esc(a)}</p>
            </details>`,
          ).join('')}
        </div>
      </div>
    </section>

    <section class="section-tight" id="privacy">
      <div class="container prose">
        <h2>Privacy &amp; security</h2>
        <p class="muted">
          Accounts are protected by hashed passwords (scrypt with a per-user salt) and an httpOnly signed session cookie — passwords are never stored in readable form and never kept in the browser.
          Professional contact numbers are revealed only to signed-in customers, and every contact request is logged. Payment records and UTR submissions are visible only to the professional who made them and to administrators.
          Public pages expose only the fields needed to find and evaluate a professional — never private addresses, payment records or customer inquiries.
        </p>
        <h2 id="terms">Terms of use</h2>
        <p class="muted">
          Work FinDoFy is a discovery platform. Professionals are independent service providers; always agree scope, price and timelines directly. Listings that are misleading, fraudulent or unlawful are removed.
          Paid plans are non-refundable once verified, except where required by law.
        </p>
      </div>
    </section>
  </div>`;

  return { title: 'Help & support', html };
}
