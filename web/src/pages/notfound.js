export async function render() {
  const html = `<div class="page-root">
    <div class="container section center" style="max-width:640px;padding-top:80px">
      <div style="font-size:3rem">🧭</div>
      <h1>Page not found</h1>
      <p class="muted">The page you were looking for doesn't exist or has moved.</p>
      <div class="row" style="justify-content:center;gap:10px;margin-top:18px">
        <a class="btn btn-primary" href="/" data-link>Back to home</a>
        <a class="btn btn-ghost" href="/search" data-link>Search professionals</a>
      </div>
    </div>
  </div>`;
  return { title: 'Page not found', html };
}
