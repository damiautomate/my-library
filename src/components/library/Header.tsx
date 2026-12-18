"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  Library,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Search as SearchIcon,
  Settings,
  Sun,
  User as UserIcon,
  X as XIcon,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { signOutUser } from "@/lib/firebase/auth";
import { CommandPalette } from "./CommandPalette";

const NAV_LINKS = [
  { href: "/library", label: "Library" },
  { href: "/library/prescriber", label: "Prescriber" },
  { href: "/library/plan", label: "Plan & Sprints" },
  { href: "/library/coach", label: "Coach" },
  { href: "/library/browse", label: "Browse" },
  { href: "/library/shelf", label: "My Shelf" },
  { href: "/library/passport", label: "Passport" },
];

type SchemeMode = "system" | "light" | "dark";

export function Header() {
  const { firebaseUser, userDoc, isAdmin } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [scheme, setScheme] = useState<SchemeMode>("system");
  // Portal target only exists in the browser; gate on mount to stay SSR-safe.
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    try {
      const saved = localStorage.getItem("color-scheme");
      if (saved === "light" || saved === "dark") setScheme(saved);
    } catch {}
  }, []);

  // Global Ctrl+K / Cmd+K Command Palette shortcut
  useEffect(() => {
    if (!firebaseUser) return;
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [firebaseUser]);

  // Close drawer on route change
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  // Lock background scroll while the drawer is open.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  function cycleScheme() {
    const next: SchemeMode =
      scheme === "system" ? "dark" : scheme === "dark" ? "light" : "system";
    setScheme(next);
    try {
      const meta = document.querySelector('meta[name="color-scheme"]');
      if (next === "system") {
        localStorage.removeItem("color-scheme");
        if (meta) meta.setAttribute("content", "light dark");
      } else {
        localStorage.setItem("color-scheme", next);
        if (meta) meta.setAttribute("content", next);
      }
    } catch {}
  }

  async function handleSignOut() {
    await signOutUser();
    router.push("/");
  }

  const displayNameShort =
    userDoc?.display_name?.split(/[\s|]/)[0] ?? "Reader";

  return (
    <header className="border-b ml-hairline bg-parchment-50/80 backdrop-blur-sm">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3.5 md:px-6">
        <Link
          href={firebaseUser ? "/library" : "/"}
          className="group flex items-center gap-2.5 flex-shrink-0"
        >
          <span className="rounded-full border ml-hairline bg-parchment-100 p-1.5 transition-colors group-hover:bg-parchment-200">
            <Library size={16} className="text-oxblood-700" />
          </span>
          <span className="font-display text-xl tracking-tight">
            My Library
          </span>
        </Link>

        {/* Desktop nav */}
        <nav className="hidden items-center gap-0.5 text-sm lg:flex">
          {firebaseUser ? (
            <>
              {NAV_LINKS.map((l) => {
                const active =
                  l.href === "/library"
                    ? pathname === "/library"
                    : pathname?.startsWith(l.href);
                return (
                  <Link
                    key={l.href}
                    href={l.href}
                    className={
                      "rounded-sm px-2.5 py-1.5 transition-colors " +
                      (active
                        ? "bg-parchment-100 font-medium text-oxblood-700"
                        : "text-ink-700 hover:bg-parchment-100/70 hover:text-ink-900")
                    }
                  >
                    {l.label}
                  </Link>
                );
              })}

              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
                className="ml-1 inline-flex items-center gap-1.5 rounded-sm border ml-hairline bg-parchment-100/70 px-2 py-1 text-xs text-ink-600 hover:bg-parchment-200 hover:text-ink-900"
                title="Quick Jump (Ctrl+K)"
                aria-label="Quick Jump"
              >
                <SearchIcon size={12} />
                <span className="hidden xl:inline font-mono text-[0.6rem]">⌘K</span>
              </button>

              <button
                type="button"
                onClick={cycleScheme}
                className="rounded-sm p-1.5 text-ink-600 hover:bg-parchment-100 hover:text-ink-900"
                title={`Theme: ${scheme} (click to cycle)`}
                aria-label={`Color theme: ${scheme}`}
              >
                {scheme === "dark" ? (
                  <Moon size={14} />
                ) : scheme === "light" ? (
                  <Sun size={14} />
                ) : (
                  <Monitor size={14} />
                )}
              </button>

              {isAdmin && (
                <Link
                  href="/admin"
                  className={
                    "flex items-center gap-1 rounded-sm px-2.5 py-1.5 transition-colors " +
                    (pathname?.startsWith("/admin")
                      ? "bg-parchment-100 text-oxblood-700"
                      : "text-ink-700 hover:text-ink-900")
                  }
                >
                  <Settings size={14} />
                  Admin
                </Link>
              )}

              <div className="mx-1.5 h-5 w-px bg-ink-500/20" />
              <div className="hidden items-center gap-1.5 px-1.5 py-1.5 font-mono text-[0.62rem] uppercase tracking-[0.14em] text-ink-600 xl:flex">
                <UserIcon size={12} />
                {displayNameShort}
              </div>
              <button
                onClick={handleSignOut}
                className="flex items-center gap-1.5 rounded-sm px-2 py-1.5 text-ink-600 hover:bg-parchment-100 hover:text-ink-900"
                aria-label="Sign out"
              >
                <LogOut size={14} />
              </button>
            </>
          ) : (
            <Link
              href="/login"
              className="rounded-sm border border-ink-500/30 px-4 py-1.5 text-ink-800 hover:bg-parchment-100"
            >
              Enter
            </Link>
          )}
        </nav>

        {/* Mobile: Quick Jump + Theme + Hamburger */}
        <div className="flex items-center gap-1 lg:hidden">
          {firebaseUser ? (
            <>
              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
                className="rounded-sm p-2 text-ink-700 hover:bg-parchment-100"
                aria-label="Quick Jump"
              >
                <SearchIcon size={16} />
              </button>
              <button
                type="button"
                onClick={cycleScheme}
                className="rounded-sm p-2 text-ink-700 hover:bg-parchment-100"
                aria-label={`Color theme: ${scheme}`}
              >
                {scheme === "dark" ? (
                  <Moon size={16} />
                ) : scheme === "light" ? (
                  <Sun size={16} />
                ) : (
                  <Monitor size={16} />
                )}
              </button>
              <button
                type="button"
                onClick={() => setOpen(true)}
                className="rounded-sm p-2 text-ink-700 hover:bg-parchment-100"
                aria-label="Open menu"
              >
                <Menu size={18} />
              </button>
            </>
          ) : (
            <Link
              href="/login"
              className="rounded-sm border border-ink-500/30 px-3 py-1.5 text-sm text-ink-800 hover:bg-parchment-100"
            >
              Enter
            </Link>
          )}
        </div>
      </div>

      {/* Global Command Palette */}
      {firebaseUser && (
        <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      )}

      {/* Mobile drawer */}
      {mounted &&
        open &&
        firebaseUser &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] bg-ink-900/60 lg:hidden"
            onClick={() => setOpen(false)}
            role="dialog"
            aria-modal="true"
          >
            <div
              className="ml-auto flex h-full w-72 max-w-[85vw] flex-col overflow-y-auto border-l border-ink-900/10 bg-parchment-50 shadow-paper-lg"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b ml-hairline px-5 py-4">
                <div className="flex items-center gap-2 font-mono text-[0.65rem] uppercase tracking-[0.2em] text-ink-600">
                  <UserIcon size={12} />
                  {displayNameShort}
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="rounded-sm p-1 text-ink-600 hover:bg-parchment-100"
                  aria-label="Close menu"
                >
                  <XIcon size={16} />
                </button>
              </div>

              <nav className="flex flex-1 flex-col">
                {NAV_LINKS.map((l) => {
                  const active =
                    l.href === "/library"
                      ? pathname === "/library"
                      : pathname?.startsWith(l.href);
                  return (
                    <Link
                      key={l.href}
                      href={l.href}
                      className={
                        "border-b ml-hairline px-5 py-3 font-display text-lg transition-colors " +
                        (active
                          ? "bg-parchment-100 text-oxblood-700"
                          : "text-ink-800 hover:bg-parchment-100")
                      }
                    >
                      {l.label}
                    </Link>
                  );
                })}
                <Link
                  href="/library/search"
                  className="border-b ml-hairline px-5 py-3 font-display text-lg text-ink-800 hover:bg-parchment-100"
                >
                  Full Catalogue Search
                </Link>
                {isAdmin && (
                  <Link
                    href="/admin"
                    className="flex items-center gap-2 border-b ml-hairline px-5 py-3 font-display text-lg text-ink-800 hover:bg-parchment-100"
                  >
                    <Settings size={14} />
                    Admin
                  </Link>
                )}
              </nav>

              <button
                type="button"
                onClick={handleSignOut}
                className="flex items-center gap-2 border-t ml-hairline px-5 py-4 text-sm text-ink-600 hover:bg-parchment-100 hover:text-oxblood-700"
              >
                <LogOut size={14} />
                Sign out
              </button>
            </div>
          </div>,
          document.body,
        )}
    </header>
  );
}
