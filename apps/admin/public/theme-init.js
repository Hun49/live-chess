(function () {
  try {
    var saved = localStorage.getItem("lc-admin-theme");
    var prefersDark =
      window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    var isDark = saved === "dark" || (saved !== "light" && prefersDark);
    document.documentElement.classList.toggle("dark", isDark);
  } catch {
    /* ignore */
  }
})();
