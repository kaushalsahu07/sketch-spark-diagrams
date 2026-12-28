// Run before the first paint. Only explicit preferences override system changes.
(() => {
  const root = document.documentElement;
  try {
    const saved = localStorage.getItem("themePreference");
    if (saved === "light" || saved === "dark") {
      root.dataset.themePreference = saved;
    } else if (localStorage.getItem("theme") === "dark") {
      // Older versions saved light by default, but dark was an explicit choice.
      root.dataset.themePreference = "dark";
    }
  } catch {
    // Storage may be disabled. Follow the device setting.
  }
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  function applyTheme() {
    const theme = root.dataset.themePreference ?? (media.matches ? "dark" : "light");
    root.classList.toggle("light", theme === "light");
    root.classList.toggle("dark", theme === "dark");
    root.style.colorScheme = theme;
  }
  applyTheme();

  // Static pages stay open in separate tabs without the React theme provider.
  if (document.currentScript?.hasAttribute("data-live")) {
    media.addEventListener("change", applyTheme);
    window.addEventListener("storage", ({ key, newValue }) => {
      if (key !== "themePreference" && key !== null) return;
      if (newValue === "light" || newValue === "dark") root.dataset.themePreference = newValue;
      else delete root.dataset.themePreference;
      applyTheme();
    });
  }
})();
