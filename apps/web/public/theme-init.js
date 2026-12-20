// Applies the saved theme before Angular boots, so a dark-mode user never sees a
// white flash. A separate file (not inline) because the CSP allows only same-origin
// scripts. Keep the key and values in sync with core/theme/theme.service.ts.
(() => {
  let preference = 'system';
  try {
    preference = localStorage.getItem('tf-theme') || 'system';
  } catch {
    // Storage disabled: follow the OS.
  }
  const dark =
    preference === 'dark' ||
    (preference !== 'light' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);
  const theme = dark ? 'dark' : 'light';
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
})();
