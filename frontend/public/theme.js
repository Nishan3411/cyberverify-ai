// Runs before the first paint, so the page never flashes in the wrong theme.
try {
  var p = JSON.parse(localStorage.getItem("cv-prefs") || "{}"), d = document.documentElement;
  if (p.theme === "dark" || ((p.theme || "system") === "system" && matchMedia("(prefers-color-scheme: dark)").matches)) d.dataset.theme = "dark";
  if (p.size) d.dataset.size = p.size;
  if (p.contents === false) d.dataset.contents = "hidden";
} catch (e) {}
