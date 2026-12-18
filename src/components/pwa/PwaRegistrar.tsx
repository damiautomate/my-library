"use client";

import { useEffect } from "react";

export function PwaRegistrar() {
  useEffect(() => {
    if (typeof window === "undefined") return;
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    const onStorage = (ev: StorageEvent) => {
      if (ev.key === "color-scheme") {
        const meta = document.querySelector('meta[name="color-scheme"]');
        if (meta) {
          meta.setAttribute("content", ev.newValue || "light dark");
        }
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
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  return null;
}

export function setAppColorScheme(mode: "system" | "light" | "dark"): void {
  if (typeof window === "undefined") return;
  try {
    if (mode === "system") {
      window.localStorage.removeItem("color-scheme");
    } else {
      window.localStorage.setItem("color-scheme", mode);
    }
  } catch {}
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.setAttribute("content", mode === "system" ? "light dark" : mode);
  }
}

export function getAppColorScheme(): "system" | "light" | "dark" {
  if (typeof window === "undefined") return "system";
  try {
    const v = window.localStorage.getItem("color-scheme");
    if (v === "light" || v === "dark") return v;
  } catch {}
  return "system";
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
