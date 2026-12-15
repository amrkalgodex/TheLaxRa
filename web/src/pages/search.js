import { api } from '../lib/api.js';
import { esc, proRow, emptyState, skeletons, wireCardActions } from '../lib/ui.js';
import { searchBarMarkup, wireSearchBar } from '../lib/searchbar.js';
import { navigate } from '../lib/router.js';

export async function render(ctx) {
  const q = ctx.query.q || '';
  const filters = {
    state: ctx.query.state || '',
    district: ctx.query.district || '',
    city: ctx.query.city || '',
  };
  const page = Math.max(1, Number.parseInt(ctx.query.page, 10) || 1);

  const params = new URLSearchParams({ q, page: String(page), limit: '12' });
  Object.entries(filters).forEach(([k, v]) => v && params.set(k, v));

  let data = null;
  let locations = [];
  let error = null;
  try {
    const [result, loc] = await Promise.all([api.get(`/search?${params}`), api.get('/locations')]);
    data = result;
    locations = loc.states || [];
  } catch (err) {
    error = err;
  }

  const byId = Object.fromEntries((data?.results || []).map((p) => [p.id, p]));
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;
  const activeState = locations.find((s) => s.state === filters.state);
  const districts = activeState?.districts || [];
  const activeDistrict = districts.find((d) => d.district === filters.district);
  const cities = activeDistrict?.cities || [];

  const heading = q ? `Results for “${esc(q)}”` : filters.city || filters.state ? `Professionals in ${esc(filters.city || filters.state)}` : 'All professionals in India';

  const html = `<div class="page-root">
    <div class="container search-page">
      <div style="max-width:820px;margin-bottom:6px">
        ${searchBarMarkup({ value: q })}
      </div>
      <div class="row small muted" style="gap:6px">
        <span>🇮🇳 All India search</span>
        <span>·</span>
        <span>Filter by state, district and city — or search the whole country.</span>
      </div>

      <div class="search-layout">
        <aside class="filters" id="filters">
          <div class="row row-between">
            <h4 style="margin:0">Location</h4>
            ${filters.state || filters.city ? '<button class="btn btn-ghost btn-sm" id="clear-filters">All India</button>' : ''}
          </div>
          <div class="field" style="margin:0">
            <label for="f-state">State</label>
            <select class="select" id="f-state">
              <option value="">All India</option>
              ${locations.map((s) => `<option value="${esc(s.state)}" ${s.state === filters.state ? 'selected' : ''}>${esc(s.state)}</option>`).join('')}
            </select>
          </div>
          <div class="field" style="margin:0">
            <label for="f-district">District</label>
            <select class="select" id="f-district" ${districts.length ? '' : 'disabled'}>
              <option value="">Any district</option>
              ${districts.map((d) => `<option value="${esc(d.district)}" ${d.district === filters.district ? 'selected' : ''}>${esc(d.district)}</option>`).join('')}
            </select>
          </div>
          <div class="field" style="margin:0">
            <label for="f-city">City</label>
            <select class="select" id="f-city" ${cities.length ? '' : 'disabled'}>
              <option value="">Any city</option>
              ${cities.map((c) => `<option value="${esc(c)}" ${c === filters.city ? 'selected' : ''}>${esc(c)}</option>`).join('')}
            </select>
          </div>
          <p class="tiny muted" style="margin:0">Showing ${data?.total ?? 0} matching profile${data?.total === 1 ? '' : 's'}${data ? ` in ${data.took} ms` : ''}.</p>
        </aside>

        <div>
          <div class="results-head">
            <div>
              <h1 style="font-size:1.5rem;margin:0">${heading}</h1>
              <p class="small muted" style="margin:4px 0 0">
                ${
                  data
                    ? `${data.total} professional${data.total === 1 ? '' : 's'}${data.matched_terms?.length ? ` · matched on ${data.matched_terms.slice(0, 4).map((t) => `<span class="chip">${esc(t)}</span>`).join(' ')}` : ''}`
                    : 'Searching…'
                }
              </p>
            </div>
          </div>

          <div class="results-list" id="results">
            ${
              error
                ? `<div class="alert alert-danger">${esc(error.message)}</div>`
                : !data
                  ? skeletons(4)
                  : data.results.length
                    ? data.results.map((p) => proRow(p, { favorited: p.is_favorited, reason: p.match_reason || '' })).join('')
                    : emptyState({
                        icon: '🔍',
                        title: q ? `No professionals matched “${q}” yet` : 'No professionals listed here yet',
                        body: q
                          ? 'Try a shorter or related term, check the spelling, or search All India instead of a single city.'
                          : 'Once professionals in this area are approved, they will appear here.',
                        action: `<div class="row" style="justify-content:center;gap:8px;margin-top:8px">
                          ${['Plumber', 'Electrician', 'PVC Panel', 'Tiles Contractor', 'Fertilizer']
                            .map((t) => `<a class="chip" href="/search?q=${encodeURIComponent(t)}" data-link>${t}</a>`)
                            .join('')}
                        </div>`,
                      })
            }
          </div>

          ${
            data && totalPages > 1
              ? `<nav class="pagination" aria-label="Pagination">
                  <button ${page <= 1 ? 'disabled' : ''} data-page="${page - 1}">← Prev</button>
                  ${Array.from({ length: totalPages }, (_, i) => i + 1)
                    .filter((n) => Math.abs(n - page) < 3 || n === 1 || n === totalPages)
                    .map((n) => `<button class="${n === page ? 'on' : ''}" data-page="${n}">${n}</button>`)
                    .join('')}
                  <button ${page >= totalPages ? 'disabled' : ''} data-page="${page + 1}">Next →</button>
                </nav>`
              : ''
          }
        </div>
      </div>
    </div>
  </div>`;

  return {
    title: q ? `${q} professionals` : 'Search professionals',
    html,
    after(view) {
      const root = view.querySelector('.page-root');
      wireSearchBar(root);
      wireCardActions(root, byId);

      const go = (patch) => {
        const next = { q, state: filters.state, district: filters.district, city: filters.city, ...patch };
        const params = new URLSearchParams();
        Object.entries(next).forEach(([k, v]) => v && params.set(k, v));
        navigate(`/search${params.toString() ? `?${params}` : ''}`);
      };

      root.querySelector('#f-state')?.addEventListener('change', (e) => go({ state: e.target.value, district: '', city: '' }));
      root.querySelector('#f-district')?.addEventListener('change', (e) => go({ district: e.target.value, city: '' }));
      root.querySelector('#f-city')?.addEventListener('change', (e) => go({ city: e.target.value }));
      root.querySelector('#clear-filters')?.addEventListener('click', () => go({ state: '', district: '', city: '' }));
      root.querySelectorAll('[data-page]').forEach((button) => {
        button.addEventListener('click', () => go({ page: button.dataset.page }));
      });
    },
  };
}
