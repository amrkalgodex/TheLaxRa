import { api } from './api.js';
import { esc } from './ui.js';
import { navigate } from './router.js';

export function searchBarMarkup({ value = '', compact = false } = {}) {
  return `<form class="search-shell" role="search" id="wf-search" data-compact="${compact}">
    <span class="search-icon" aria-hidden="true">🔍</span>
    <input id="wf-search-input" name="q" type="search" autocomplete="off" enterkeyhint="search"
      value="${esc(value)}" placeholder="Try “PVC panel”, “plumber”, “tiles contractor”, “खाद”…"
      aria-label="Search professionals by service, skill or location" />
    <button type="button" class="mic" id="wf-mic" aria-label="Search by voice" title="Voice search — speak in Hindi or English">🎙️</button>
    <button class="btn btn-primary" type="submit">Search</button>
    <div id="wf-suggest" class="suggest-panel" hidden></div>
  </form>`;
}

export function wireSearchBar(root, { onSubmit } = {}) {
  const form = root.querySelector('#wf-search');
  if (!form) return;
  const input = form.querySelector('#wf-search-input');
  const panel = form.querySelector('#wf-suggest');
  const mic = form.querySelector('#wf-mic');

  const go = (value) => {
    const q = String(value ?? input.value).trim();
    if (onSubmit) return onSubmit(q);
    navigate(q ? `/search?q=${encodeURIComponent(q)}` : '/search');
  };

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    panel.hidden = true;
    go();
  });

  let timer = null;
  let lastQuery = '';
  input.addEventListener('input', () => {
    clearTimeout(timer);
    const value = input.value.trim();
    if (value.length < 1) {
      panel.hidden = true;
      return;
    }
    timer = setTimeout(async () => {
      if (value === lastQuery) return;
      lastQuery = value;
      try {
        const data = await api.get(`/search/suggest?q=${encodeURIComponent(value)}`);
        renderSuggestions(panel, data, (text) => {
          input.value = text;
          panel.hidden = true;
          go(text);
        });
      } catch {
        panel.hidden = true;
      }
    }, 180);
  });

  input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') panel.hidden = true;
  });

  document.addEventListener(
    'click',
    (event) => {
      if (!form.contains(event.target)) panel.hidden = true;
    },
    { capture: true },
  );

  // Voice search through the browser's speech recognition (Hindi or English).
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (Speech && mic) {
    mic.addEventListener('click', () => {
      const recognition = new Speech();
      recognition.lang = input.dataset.lang || 'en-IN';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      mic.classList.add('listening');
      mic.textContent = '⏺';
      recognition.onresult = (event) => {
        const text = event.results?.[0]?.[0]?.transcript || '';
        if (text) {
          input.value = text;
          go(text);
        }
      };
      recognition.onerror = () => {
        mic.classList.remove('listening');
        mic.textContent = '🎙️';
      };
      recognition.onend = () => {
        mic.classList.remove('listening');
        mic.textContent = '🎙️';
      };
      try {
        recognition.start();
      } catch {
        mic.classList.remove('listening');
        mic.textContent = '🎙️';
      }
    });
    // Long-press / right-click switches to Hindi recognition.
    mic.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      input.dataset.lang = input.dataset.lang === 'hi-IN' ? 'en-IN' : 'hi-IN';
      mic.title = `Voice language: ${input.dataset.lang === 'hi-IN' ? 'Hindi' : 'English'} (right-click to switch)`;
    });
  } else if (mic) {
    mic.addEventListener('click', () => {
      mic.title = 'Voice search is not supported in this browser.';
    });
  }
}

function renderSuggestions(panel, data, onPick) {
  const groups = [
    ['Recent searches', (data.recent || []).map((t) => ({ text: t, type: 'recent' }))],
    ['Services', data.service_suggestions || []],
    ['Categories', data.category_suggestions || []],
    ['Popular searches', (data.popular || []).map((t) => ({ text: t, type: 'popular' }))],
  ].filter(([, items]) => items.length);

  if (!groups.length) {
    panel.hidden = true;
    return;
  }

  panel.innerHTML = groups
    .map(
      ([label, items]) => `
      <div class="suggest-group">${esc(label)}</div>
      ${items
        .map(
          (item) => `<button type="button" class="suggest-item" data-text="${esc(item.text)}">
            <span>${label === 'Recent searches' ? '🕘' : label === 'Categories' ? '📂' : '🔍'}</span>
            <span>${esc(item.text)}</span>
            <span class="tag">${esc(item.type || '')}</span>
          </button>`,
        )
        .join('')}`,
    )
    .join('');

  panel.hidden = false;
  panel.querySelectorAll('.suggest-item').forEach((button) => {
    button.addEventListener('click', () => onPick(button.dataset.text));
  });
}
