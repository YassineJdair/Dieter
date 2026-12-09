// Per-device appearance: mode (system/light/dark), colour theme and text size.
export type Mode = "system" | "light" | "dark";
export type Size = "standard" | "large";
export const THEMES = [
  { id: "herb", name: "Herb", swatch: "#2f6b4f" },
  { id: "ocean", name: "Ocean", swatch: "#1f5f99" },
  { id: "sunset", name: "Sunset", swatch: "#c2492f" },
  { id: "plum", name: "Plum", swatch: "#6b3fa0" },
  { id: "rose", name: "Rose", swatch: "#b23a66" },
  { id: "slate", name: "Slate", swatch: "#334155" },
] as const;
export type ThemeId = (typeof THEMES)[number]["id"];
export type Appearance = { mode: Mode; theme: ThemeId; size: Size };

const KEY = "dieter-appearance";
export function loadAppearance(): Appearance {
  try {
    const a = JSON.parse(localStorage.getItem(KEY) || "{}");
    return { mode: a.mode ?? "system", theme: a.theme ?? "herb", size: a.size ?? "standard" };
  } catch { return { mode: "system", theme: "herb", size: "standard" }; }
}
export function applyAppearance(a: Appearance) {
  const r = document.documentElement;
  r.dataset.mode = a.mode;
  r.dataset.theme = a.theme;
  r.dataset.size = a.size;
  try { localStorage.setItem(KEY, JSON.stringify(a)); } catch { /* private mode */ }
  // status-bar / browser chrome colour follows the header
  requestAnimationFrame(() => {
    const c = getComputedStyle(document.querySelector(".top") ?? r).getPropertyValue("background-color") || "#2f6b4f";
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", c);
  });
}
