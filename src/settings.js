// Appearance settings: validation, application (CSS custom properties) and
// persistence (server file, mirrored in localStorage for a flash-free load).

import { loadSettings, storeSettings } from './api.js';

export const DEFAULTS = Object.freeze({
  theme: 'system', // 'system' | 'light' | 'dark'
  textWidth: 70, // characters
  fontSize: 18, // px
  fontFamily: 'serif', // 'serif' | 'sans' | 'mono'
  lineHeight: 1.7,
});

export const LIMITS = Object.freeze({
  textWidth: { min: 50, max: 100, step: 1 },
  fontSize: { min: 14, max: 24, step: 1 },
  lineHeight: { min: 1.4, max: 2.0, step: 0.1 },
});

const THEMES = ['system', 'light', 'dark'];

const FONT_STACKS = {
  serif: "Charter, 'Bitstream Charter', 'Sitka Text', Cambria, Georgia, serif",
  sans: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', sans-serif",
  mono: "ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace",
};

// Read by the inline script in index.html before first paint; keep in sync.
const CACHE_KEY = 'writing.appearance';

const clamp = (value, { min, max }, fallback) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(Math.max(number, min), max) : fallback;
};

/** Returns a complete, valid settings object from any (possibly partial) input. */
export function sanitize(raw = {}) {
  return {
    theme: THEMES.includes(raw.theme) ? raw.theme : DEFAULTS.theme,
    textWidth: Math.round(clamp(raw.textWidth, LIMITS.textWidth, DEFAULTS.textWidth)),
    fontSize: Math.round(clamp(raw.fontSize, LIMITS.fontSize, DEFAULTS.fontSize)),
    fontFamily: raw.fontFamily in FONT_STACKS ? raw.fontFamily : DEFAULTS.fontFamily,
    lineHeight:
      Math.round(clamp(raw.lineHeight, LIMITS.lineHeight, DEFAULTS.lineHeight) * 10) / 10,
  };
}

function toAppearance(settings) {
  return {
    theme: settings.theme,
    vars: {
      '--text-width': `${settings.textWidth}ch`,
      '--text-size': `${settings.fontSize}px`,
      '--text-font': FONT_STACKS[settings.fontFamily],
      '--text-line-height': String(settings.lineHeight),
    },
  };
}

/** Applies settings to the page and caches them for the next load. */
export function applySettings(settings) {
  const appearance = toAppearance(settings);
  const root = document.documentElement;
  for (const [name, value] of Object.entries(appearance.vars)) root.style.setProperty(name, value);
  root.dataset.theme = appearance.theme;
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(appearance));
  } catch {
    // Storage may be unavailable (private mode); the server copy still works.
  }
}

export async function fetchSettings() {
  return sanitize(await loadSettings());
}

let saveTimer;

/** Persists settings to the server, debounced while sliders are dragged. */
export function saveSettings(settings, onError) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => storeSettings(settings).catch(onError), 400);
}
