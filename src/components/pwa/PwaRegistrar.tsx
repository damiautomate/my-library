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
    let cleanupSw: (() => void) | undefined;
    if ("serviceWorker" in navigator) {
      const hadController = Boolean(navigator.serviceWorker.controller);
      let reloaded = false;
      const onControllerChange = () => {
        if (!hadController || reloaded) return;
        try {
          const last = Number(
            window.sessionStorage.getItem("ml.sw.reloaded") || "0",
          );
          if (Date.now() - last < 15000) return;
          window.sessionStorage.setItem("ml.sw.reloaded", String(Date.now()));
        } catch {}
        reloaded = true;
        window.location.reload();
      };
      navigator.serviceWorker.addEventListener(
        "controllerchange",
        onControllerChange,
      );
      cleanupSw = () =>
        navigator.serviceWorker.removeEventListener(
          "controllerchange",
          onControllerChange,
        );
      navigator.serviceWorker
        .register("/sw.js")
        .then((reg) => {
          void reg.update().catch(() => {});
        })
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
      cleanupSw?.();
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

export function setAppPaperTint(tint: "crisp" | "warm" | "dim"): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem("ml-paper-tint", tint);
  } catch {}
  document.documentElement.dataset.paperTint = tint;
}

export function getAppPaperTint(): "crisp" | "warm" | "dim" {
  if (typeof window === "undefined") return "crisp";
  try {
    const v = window.localStorage.getItem("ml-paper-tint");
    if (v === "warm" || v === "dim" || v === "crisp") return v;
  } catch {}
  return "crisp";
}
