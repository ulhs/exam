(function () {
    const themeStorageKey = "ulhs-theme";
    const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");

    function readSavedTheme() {
        try {
            return localStorage.getItem(themeStorageKey);
        } catch (error) {
            console.warn("Unable to read the saved theme preference.", error);
            return null;
        }
    }

    function saveTheme(theme) {
        try {
            localStorage.setItem(themeStorageKey, theme);
        } catch (error) {
            console.warn("Unable to save the theme preference.", error);
        }
    }

    function applyTheme(theme) {
        const isDark = theme === "dark";
        const isFilipino = document.documentElement.lang === "fil";
        document.documentElement.classList.toggle("dark-mode", isDark);
        document.querySelectorAll("[data-theme-toggle]").forEach((button) => {
            button.textContent = isDark ? "☀" : "☾";
            button.title = isDark
                ? (isFilipino ? "Lumipat sa maliwanag na tema" : "Switch to light theme")
                : (isFilipino ? "Lumipat sa madilim na tema" : "Switch to dark theme");
            button.setAttribute("aria-label", button.title);
            button.setAttribute("aria-pressed", String(isDark));
        });
    }

    let savedTheme = readSavedTheme();
    if (savedTheme !== "dark" && savedTheme !== "light") {
        savedTheme = null;
    }
    applyTheme(savedTheme || (systemTheme.matches ? "dark" : "light"));

    function followSystemTheme(event) {
        if (savedTheme === null) {
            applyTheme(event.matches ? "dark" : "light");
        }
    }

    if (typeof systemTheme.addEventListener === "function") {
        systemTheme.addEventListener("change", followSystemTheme);
    } else if (typeof systemTheme.addListener === "function") {
        systemTheme.addListener(followSystemTheme);
    }

    function initializeThemeControls() {
        applyTheme(document.documentElement.classList.contains("dark-mode") ? "dark" : "light");
        document.querySelectorAll("[data-theme-toggle]").forEach((button) => {
            button.addEventListener("click", () => {
                const nextTheme = document.documentElement.classList.contains("dark-mode") ? "light" : "dark";
                savedTheme = nextTheme;
                saveTheme(nextTheme);
                applyTheme(nextTheme);
            });
        });
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", initializeThemeControls, { once: true });
    } else {
        initializeThemeControls();
    }
})();
