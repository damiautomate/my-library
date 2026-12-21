"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/**
 * Immediate top-edge progress bar that activates the instant any internal link
 * is clicked, eliminating the "did my click register?" feeling on slower networks.
 */
export function NavigationProgress() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [active, setActive] = useState(false);
  const [progress, setProgress] = useState(0);
  const timerRef = useRef<number | null>(null);
  const hideRef = useRef<number | null>(null);

  // Complete bar whenever route finishes changing
  useEffect(() => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (active) {
      setProgress(100);
      hideRef.current = window.setTimeout(() => {
        setActive(false);
        setProgress(0);
      }, 220);
    }
    return () => {
      if (hideRef.current) window.clearTimeout(hideRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, searchParams]);

  // Listen for internal link clicks globally
  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
        return;
      }
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest("a") as HTMLAnchorElement | null;
      if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) {
        return;
      }
      const href = anchor.getAttribute("href");
      if (!href || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("http")) {
        return;
      }
      const currentFull =
        window.location.pathname + window.location.search;
      if (href === currentFull || href === window.location.pathname) {
        return;
      }

      if (hideRef.current) {
        window.clearTimeout(hideRef.current);
        hideRef.current = null;
      }
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
      }
      setActive(true);
      setProgress(24);
      timerRef.current = window.setInterval(() => {
        setProgress((p) => (p >= 90 ? 90 : p + Math.max(2, (90 - p) * 0.18)));
      }, 160);
      // Safety auto-hide if a navigation cancels or fails so the bar can never get stuck
      hideRef.current = window.setTimeout(() => {
        if (timerRef.current) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
        setActive(false);
        setProgress(0);
      }, 6000);
    }

    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
  }, []);

  if (!active) return null;

  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-[3px] bg-transparent"
    >
      <div
        className="h-full bg-oxblood-600 shadow-[0_0_10px_rgba(37,99,235,0.6)] transition-all duration-150 ease-out"
        style={{ width: `${progress}%` }}
      />
    </div>
  );
}
