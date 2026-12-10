// Runs before the page is drawn: light / dark mode (the person's choice) so the screen never flashes the wrong one.
// The company's colour theme is already set on <html data-palette> by the server.
(function () {
  try {
    var pref = localStorage.getItem("stm_theme") || "system";
    var dark = pref === "dark" || (pref !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
  } catch (e) { /* private mode: app.js sets it a moment later */ }
})();
