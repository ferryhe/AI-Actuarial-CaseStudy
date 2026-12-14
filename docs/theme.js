// Both monitors share one origin on GitHub Pages. Match the pre-paint key in the HTML.
function installMonitorTheme() {
    const key = "ferryhe.monitors.theme";
    const root = document.documentElement;
    const toggle = document.querySelector("#theme-toggle");
    if (!toggle)
        return;
    const chrome = document.querySelector('meta[name="theme-color"]');
    const apply = (dark) => {
        root.dataset.theme = dark ? "dark" : "light";
        const action = dark ? "Switch to light mode" : "Switch to dark mode";
        toggle.title = action;
        toggle.setAttribute("aria-label", action);
        if (chrome)
            chrome.content = dark ? "#0c181f" : "#f1f5f6";
    };
    let inMemory = false;
    function restore() {
        if (inMemory)
            return;
        try {
            apply(localStorage.getItem(key) === "dark");
        }
        catch {
            inMemory = true;
            apply(root.dataset.theme === "dark");
        }
    }
    toggle.addEventListener("click", () => {
        apply(root.dataset.theme !== "dark");
        try {
            localStorage.setItem(key, root.dataset.theme ?? "light");
        }
        catch {
            // Storage may be disabled, including for an offline dashboard.
            inMemory = true;
        }
    });
    window.addEventListener("storage", event => {
        if (event.key === key || event.key === null)
            restore();
    });
    window.addEventListener("pageshow", restore);
    restore();
}
installMonitorTheme();
export {};
