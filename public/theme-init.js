// Applies the cached appearance before first paint, so the page does not flash
// with default styles while settings load. Loaded as a blocking classic script
// from <head>; the cache is written by applySettings() in src/settings.js.
try {
  const cached = JSON.parse(localStorage.getItem('lamp-the-words.appearance'));
  if (cached) {
    for (const [name, value] of Object.entries(cached.vars)) {
      document.documentElement.style.setProperty(name, value);
    }
    document.documentElement.dataset.theme = cached.theme;
  }
} catch {
  // No cache or storage unavailable: defaults from style.css apply.
}
