export type Theme = "light" | "dark";

let current: Theme = detectTheme();
const listeners = new Set<(theme: Theme) => void>();
let mediaQuery: MediaQueryList | null = null;
let listening = false;

export function getTheme(): Theme {
    ensureListening();
    return current;
}

export function subscribeTheme(fn: (theme: Theme) => void): () => void {
    ensureListening();
    listeners.add(fn);
    return () => {
        listeners.delete(fn);
    };
}

function ensureListening(): void {
    if (listening || typeof window === "undefined" || !window.matchMedia) return;
    listening = true;
    mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    mediaQuery.addEventListener("change", () => setTheme(detectTheme()));
}

function detectTheme(): Theme {
    if (typeof document !== "undefined") {
        const explicit = document.documentElement.dataset.theme;
        if (explicit === "dark" || explicit === "light") return explicit;
    }
    if (
        typeof window !== "undefined" &&
        window.matchMedia?.("(prefers-color-scheme: dark)").matches
    ) {
        return "dark";
    }
    return "light";
}

function setTheme(theme: Theme): void {
    if (theme === current) return;
    current = theme;
    for (const listener of listeners) listener(theme);
}

export function __resetThemeForTests(): void {
    current = "light";
    listeners.clear();
    mediaQuery = null;
    listening = false;
}
