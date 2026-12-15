import { api } from './api.js';

export const state = {
  user: null,
  professional: null,
  unread: 0,
  categories: [],
  settings: {},
  ready: false,
};

const listeners = new Set();
export function onChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function emit() {
  listeners.forEach((fn) => fn(state));
}

export async function loadSession() {
  try {
    const data = await api.get('/auth/me');
    state.user = data.user;
    state.professional = data.professional;
    state.unread = data.unreadNotifications || 0;
  } catch {
    state.user = null;
    state.professional = null;
  }
  state.ready = true;
  emit();
  return state;
}

export async function refreshSession() {
  return loadSession();
}

export function setSession({ user, professional }) {
  state.user = user || null;
  state.professional = professional || null;
  emit();
}

export async function loadCategories(force = false) {
  if (state.categories.length && !force) return state.categories;
  try {
    const data = await api.get('/categories');
    state.categories = data.categories || [];
  } catch {
    state.categories = [];
  }
  return state.categories;
}

export const isSignedIn = () => Boolean(state.user);
export const isAdmin = () => state.user?.role === 'admin';
export const isProfessional = () => state.user?.role === 'professional';

/* ------------------------------------------------------------------- theme */
export function currentTheme() {
  return document.documentElement.dataset.theme || 'light';
}

export function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem('wf-theme', theme);
  } catch {
    /* storage may be unavailable */
  }
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0a0812' : '#4F2DDB');
  document.dispatchEvent(new CustomEvent('themechange', { detail: theme }));
}

export function toggleTheme() {
  applyTheme(currentTheme() === 'dark' ? 'light' : 'dark');
}
