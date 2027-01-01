(() => {
  const theme = localStorage.getItem('appTheme');
  if (/^theme-[a-z-]+$/.test(theme ?? '')) {
    document.documentElement.className = theme;
  }
})();
