"use client";

import { useEffect } from "react";

export type AppThemeMode = "light" | "warm" | "dark";

function applyDomTheme(mode: AppThemeMode) {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.theme = mode;
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.setAttribute("content", mode === "dark" ? "dark" : "light");
  }
}

export function PwaRegistrar() {
  useEffect(() => {
    if (typeof window === "undefined") return;
    applyDomTheme(getAppTheme());
    // Unregister any legacy Service Workers and clear stale caches so navigations
    // never get blocked by ERR_FAILED or pinned to old deploys.
    // (Offline book files live safely in IndexedDB via offline-cache.ts.)
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.unregister())))
        .catch(() => {});
    }
    if ("caches" in window) {
      caches
        .keys()
        .then((keys) =>
          Promise.all(
            keys
              .filter((k) => k.startsWith("my-library"))
              .map((k) => caches.delete(k)),
          ),
        )
        .catch(() => {});
    }
    const onStorage = (ev: StorageEvent) => {
      if (ev.key === "ml-theme") {
        const next =
          ev.newValue === "dark" || ev.newValue === "warm" ? ev.newValue : "light";
        applyDomTheme(next);
      }
      if (ev.key === "ml-paper-tint") {
        if (ev.newValue) {
          document.documentElement.dataset.paperTint = ev.newValue;
        } else {
          delete document.documentElement.dataset.paperTint;
        }
      }
    };
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  return null;
}

export function setAppTheme(mode: AppThemeMode): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem("ml-theme", mode);
  } catch {}
  applyDomTheme(mode);
  window.dispatchEvent(new CustomEvent("ml-theme-change", { detail: mode }));
}

export function getAppTheme(): AppThemeMode {
  if (typeof window === "undefined") return "light";
  try {
    const v = window.localStorage.getItem("ml-theme");
    if (v === "light" || v === "warm" || v === "dark") return v;
  } catch {}
  return "light";
}

// Backwards-compatible helpers used by Reader Appearance dialog
export function setAppColorScheme(mode: "system" | "light" | "dark"): void {
  if (mode === "dark") setAppTheme("dark");
  else if (mode === "system") setAppTheme("warm");
  else setAppTheme("light");
}

export function getAppColorScheme(): "system" | "light" | "dark" {
  const t = getAppTheme();
  if (t === "dark") return "dark";
  if (t === "warm") return "system";
  return "light";
}

export function setAppPaperTint(tint: "crisp" | "warm" | "dim" | "oled"): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem("ml-paper-tint", tint);
  } catch {}
  document.documentElement.dataset.paperTint = tint;
}

export function getAppPaperTint(): "crisp" | "warm" | "dim" | "oled" {
  if (typeof window === "undefined") return "crisp";
  try {
    const v = window.localStorage.getItem("ml-paper-tint");
    if (v === "warm" || v === "dim" || v === "oled" || v === "crisp") return v;
  } catch {}
  return "crisp";
}
