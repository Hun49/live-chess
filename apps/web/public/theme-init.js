(function () {
  try {
    var raw = localStorage.getItem("livechess.settings.v1") || "{}";
    var s = JSON.parse(raw);
    var prefersDark =
      window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    var resolved =
      s.theme === "dark" ? "dark" : s.theme === "light" ? "light" : prefersDark ? "dark" : "light";
    document.documentElement.classList.toggle("dark", resolved === "dark");
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute("content", resolved === "dark" ? "#111113" : "#ffffff");
  } catch {
    // Ignore storage access errors in restricted browsing contexts.
  }
})();
