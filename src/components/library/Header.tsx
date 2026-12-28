"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  Award,
  BookMarked,
  BookOpen,
  Calendar,
  Compass,
  HeartHandshake,
  Home,
  Library,
  LogOut,
  Menu,
  Moon,
  Plus,
  Search as SearchIcon,
  Settings,
  Sparkles,
  Stethoscope,
  Sun,
  Sunrise,
  Upload,
  X as XIcon,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { signOutUser } from "@/lib/firebase/auth";
import {
  getAppTheme,
  setAppTheme,
  type AppThemeMode,
} from "@/components/pwa/PwaRegistrar";
import { CommandPalette } from "./CommandPalette";

const PRIMARY_NAV = [
  { href: "/library", label: "Today", icon: Home, exact: true },
  { href: "/library/browse", label: "All Books", icon: Compass },
  { href: "/library/shelf", label: "My Shelf", icon: BookMarked },
  { href: "/library/prescriber", label: "Book Prescriber", icon: Stethoscope },
  { href: "/library/plan", label: "Plan & Sprints", icon: Calendar },
  { href: "/library/coach", label: "Coach & Actions", icon: HeartHandshake },
  { href: "/library/passport", label: "Passport", icon: Award },
];

const MOBILE_TABS = [
  { href: "/library", label: "Today", icon: Home, exact: true },
  { href: "/library/browse", label: "Books", icon: BookOpen },
  { href: "/library/prescriber", label: "Prescriber", icon: Stethoscope },
  { href: "/library/plan", label: "Plan", icon: Calendar },
  { href: "/library/coach", label: "Coach", icon: HeartHandshake },
];

function cleanDisplayName(raw?: string | null): string {
  if (!raw) return "Reader";
  const first = raw.split(/[\s|@]/)[0]?.replace(/\.(biz|com|org|net)$/i, "").trim();
  if (!first) return "Reader";
  return first.charAt(0).toUpperCase() + first.slice(1).toLowerCase();
}

export function Header() {
  const { firebaseUser, userDoc, isAdmin, canAddBooks } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [theme, setTheme] = useState<AppThemeMode>("light");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    setTheme(getAppTheme());
    const onThemeChange = (e: Event) => {
      const detail = (e as CustomEvent<AppThemeMode>).detail;
      if (detail) setTheme(detail);
    };
    window.addEventListener("ml-theme-change", onThemeChange);
    return () => window.removeEventListener("ml-theme-change", onThemeChange);
  }, []);

  // Activate left-sidebar + mobile-dock offset on <html> only when signed-in shell is mounted
  useEffect(() => {
    if (!firebaseUser) {
      delete document.documentElement.dataset.appShell;
      return;
    }
    document.documentElement.dataset.appShell = "active";
    return () => {
      delete document.documentElement.dataset.appShell;
    };
  }, [firebaseUser]);

  // Global Ctrl+K / Cmd+K shortcut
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

  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  function selectTheme(next: AppThemeMode) {
    setTheme(next);
    setAppTheme(next);
  }

  function cycleTheme() {
    const next: AppThemeMode =
      theme === "light" ? "warm" : theme === "warm" ? "dark" : "light";
    selectTheme(next);
  }

  async function handleSignOut() {
    await signOutUser();
    router.push("/login");
  }

  const readerName = cleanDisplayName(userDoc?.display_name ?? firebaseUser?.email);
  const readerInitial = readerName.charAt(0).toUpperCase();

  // Signed-out minimal header
  if (!firebaseUser) {
    return (
      <header className="border-b ml-hairline bg-surface/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-oxblood-600 text-white shadow-sm">
              <Library size={16} />
            </span>
            <span className="font-sans text-base font-semibold tracking-tight text-ink-900">
              My Library Studio
            </span>
          </Link>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={cycleTheme}
              className="rounded-lg p-2 text-ink-600 hover:bg-parchment-100 hover:text-ink-900"
              title={`Theme: ${theme}`}
              aria-label="Switch theme"
            >
              {theme === "dark" ? (
                <Moon size={16} />
              ) : theme === "warm" ? (
                <Sunrise size={16} />
              ) : (
                <Sun size={16} />
              )}
            </button>
            <Link
              href="/login"
              className="rounded-lg bg-oxblood-600 px-4 py-2 text-sm font-medium text-white shadow-sm transition-colors hover:bg-oxblood-700"
            >
              Sign in
            </Link>
          </div>
        </div>
      </header>
    );
  }

  return (
    <>
      {/* ================================================================= */}
      {/* DESKTOP FIXED LEFT NAVIGATION RAIL (lg+)                          */}
      {/* ================================================================= */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[244px] flex-col border-r ml-hairline bg-surface lg:flex">
        {/* Brand */}
        <div className="flex items-center justify-between px-4 pb-3 pt-5">
          <Link href="/library" className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-oxblood-600 text-white shadow-sm">
              <Library size={16} />
            </span>
            <div className="leading-tight">
              <span className="block font-sans text-sm font-bold tracking-tight text-ink-900">
                Library Studio
              </span>
              <span className="block text-[11px] text-ink-500">
                Read · Listen · Grow
              </span>
            </div>
          </Link>
        </div>

        {/* Quick Search Trigger */}
        <div className="px-3.5 pb-3">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="flex w-full items-center justify-between rounded-xl border ml-hairline bg-parchment-50 px-3 py-2 text-xs text-ink-500 transition-colors hover:border-ink-400/40 hover:bg-parchment-100 hover:text-ink-800"
          >
            <span className="flex items-center gap-2">
              <SearchIcon size={13} className="text-ink-400" />
              <span>Quick find…</span>
            </span>
            <kbd className="rounded bg-surface px-1.5 py-0.5 font-mono text-[10px] text-ink-500 shadow-2xs">
              ⌘K
            </kbd>
          </button>
        </div>

        {/* Main Navigation */}
        <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-1">
          {PRIMARY_NAV.map((item) => {
            const Icon = item.icon;
            const active = item.exact
              ? pathname === item.href
              : pathname?.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={
                  "flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13.5px] transition-all " +
                  (active
                    ? "bg-oxblood-50 font-semibold text-oxblood-700"
                    : "font-medium text-ink-600 hover:bg-parchment-100/80 hover:text-ink-900")
                }
              >
                <Icon
                  size={16}
                  className={active ? "text-oxblood-600" : "text-ink-400"}
                />
                <span>{item.label}</span>
              </Link>
            );
          })}

          {!isAdmin && canAddBooks && (
            <div className="mt-3 border-t ml-hairline pt-3">
              <Link
                href="/library/upload"
                className={
                  "flex items-center gap-2.5 rounded-xl px-3 py-2 text-[13.5px] transition-all " +
                  (pathname?.startsWith("/library/upload")
                    ? "bg-oxblood-50 font-semibold text-oxblood-700"
                    : "font-medium text-ink-600 hover:bg-parchment-100/80 hover:text-ink-900")
                }
              >
                <Upload
                  size={16}
                  className={
                    pathname?.startsWith("/library/upload")
                      ? "text-oxblood-600"
                      : "text-ink-400"
                  }
                />
                <span>Upload Book</span>
              </Link>
            </div>
          )}

          {isAdmin && (
            <div className="mt-4 border-t ml-hairline pt-3">
              <div className="mb-1 flex items-center justify-between px-3">
                <span className="text-[11px] font-semibold text-ink-400">
                  Librarian
                </span>
                <Link
                  href="/admin/books/new"
                  className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-oxblood-700 hover:bg-oxblood-50"
                  title="Add a new book"
                >
                  <Plus size={11} />
                  Add
                </Link>
              </div>
              <Link
                href="/admin"
                className={
                  "flex items-center gap-2.5 rounded-xl px-3 py-2 text-[13.5px] transition-all " +
                  (pathname === "/admin" || (pathname?.startsWith("/admin/") && !pathname?.startsWith("/admin/ai"))
                    ? "bg-oxblood-50 font-semibold text-oxblood-700"
                    : "font-medium text-ink-600 hover:bg-parchment-100/80 hover:text-ink-900")
                }
              >
                <Settings
                  size={16}
                  className={
                    pathname === "/admin" || (pathname?.startsWith("/admin/") && !pathname?.startsWith("/admin/ai"))
                      ? "text-oxblood-600"
                      : "text-ink-400"
                  }
                />
                <span>Admin Desk</span>
              </Link>
              <Link
                href="/admin/ai"
                className={
                  "flex items-center gap-2.5 rounded-xl px-3 py-2 text-[13.5px] transition-all " +
                  (pathname?.startsWith("/admin/ai")
                    ? "bg-oxblood-50 font-semibold text-oxblood-700"
                    : "font-medium text-ink-600 hover:bg-parchment-100/80 hover:text-ink-900")
                }
              >
                <Sparkles
                  size={16}
                  className={
                    pathname?.startsWith("/admin/ai")
                      ? "text-oxblood-600"
                      : "text-ink-400"
                  }
                />
                <span>AI Models</span>
              </Link>
            </div>
          )}
        </nav>

        {/* Bottom Controls: 3-Way Theme Switcher + Reader Profile */}
        <div className="space-y-3 border-t ml-hairline p-3.5">
          <div
            className="grid grid-cols-3 gap-1 rounded-xl bg-parchment-100 p-1"
            role="group"
            aria-label="Color theme"
          >
            {(
              [
                { id: "light", label: "Light", Icon: Sun },
                { id: "warm", label: "Warm", Icon: Sunrise },
                { id: "dark", label: "Dark", Icon: Moon },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = theme === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => selectTheme(id)}
                  className={
                    "flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-medium transition-all " +
                    (active
                      ? "bg-surface text-ink-900 shadow-2xs"
                      : "text-ink-500 hover:text-ink-800")
                  }
                >
                  <Icon size={12} />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2 px-1">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-oxblood-50 text-xs font-semibold text-oxblood-700">
                {readerInitial}
              </span>
              <span className="truncate text-xs font-semibold text-ink-800">
                {readerName}
              </span>
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              className="rounded-lg p-1.5 text-ink-400 transition-colors hover:bg-parchment-100 hover:text-ink-800"
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut size={14} />
            </button>
          </div>
        </div>
      </aside>

      {/* ================================================================= */}
      {/* MOBILE TOP BAR + FIXED 5-TAB BOTTOM DOCK (< lg)                   */}
      {/* ================================================================= */}
      <header className="sticky top-0 z-30 border-b ml-hairline bg-surface/90 backdrop-blur-md lg:hidden">
        <div className="flex items-center justify-between px-4 py-3">
          <Link href="/library" className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-oxblood-600 text-white">
              <Library size={14} />
            </span>
            <span className="font-sans text-sm font-bold tracking-tight text-ink-900">
              Library Studio
            </span>
          </Link>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="rounded-lg p-2 text-ink-600 hover:bg-parchment-100"
              aria-label="Quick search"
            >
              <SearchIcon size={17} />
            </button>
            <button
              type="button"
              onClick={cycleTheme}
              className="rounded-lg p-2 text-ink-600 hover:bg-parchment-100"
              aria-label={`Switch theme (${theme})`}
            >
              {theme === "dark" ? (
                <Moon size={17} />
              ) : theme === "warm" ? (
                <Sunrise size={17} />
              ) : (
                <Sun size={17} />
              )}
            </button>
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="rounded-lg p-2 text-ink-600 hover:bg-parchment-100"
              aria-label="More menu"
            >
              <Menu size={18} />
            </button>
          </div>
        </div>
      </header>

      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t ml-hairline bg-surface/95 px-2 pb-[env(safe-area-inset-bottom)] pt-1 backdrop-blur-md lg:hidden"
      >
        <div className="grid grid-cols-5">
          {MOBILE_TABS.map((item) => {
            const Icon = item.icon;
            const active = item.exact
              ? pathname === item.href
              : pathname?.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={
                  "flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[10.5px] font-medium transition-colors " +
                  (active ? "text-oxblood-600 font-semibold" : "text-ink-500")
                }
              >
                <Icon size={18} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      {/* Global Command Palette */}
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
      />

      {/* Mobile Secondary Drawer */}
      {mounted &&
        drawerOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] bg-slate-950/50 backdrop-blur-xs lg:hidden"
            onClick={() => setDrawerOpen(false)}
            role="dialog"
            aria-modal="true"
          >
            <div
              className="ml-auto flex h-full w-72 max-w-[85vw] flex-col justify-between bg-surface p-5 shadow-paper-lg"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between border-b ml-hairline pb-3">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-oxblood-50 text-xs font-semibold text-oxblood-700">
                      {readerInitial}
                    </span>
                    <span className="text-sm font-semibold text-ink-900">
                      {readerName}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDrawerOpen(false)}
                    className="rounded-lg p-1.5 text-ink-500 hover:bg-parchment-100"
                    aria-label="Close menu"
                  >
                    <XIcon size={16} />
                  </button>
                </div>

                <div className="space-y-1">
                  {PRIMARY_NAV.map((item) => {
                    const Icon = item.icon;
                    const active = item.exact
                      ? pathname === item.href
                      : pathname?.startsWith(item.href);
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        className={
                          "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium " +
                          (active
                            ? "bg-oxblood-50 text-oxblood-700 font-semibold"
                            : "text-ink-700 hover:bg-parchment-100")
                        }
                      >
                        <Icon size={16} />
                        {item.label}
                      </Link>
                    );
                  })}
                  {!isAdmin && canAddBooks && (
                    <Link
                      href="/library/upload"
                      className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-ink-700 hover:bg-parchment-100"
                    >
                      <Upload size={16} />
                      Upload Book
                    </Link>
                  )}
                  {isAdmin && (
                    <>
                      <Link
                        href="/admin"
                        className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-ink-700 hover:bg-parchment-100"
                      >
                        <Settings size={16} />
                        Admin Desk
                      </Link>
                      <Link
                        href="/admin/ai"
                        className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-ink-700 hover:bg-parchment-100"
                      >
                        <Sparkles size={16} />
                        AI Models
                      </Link>
                    </>
                  )}
                </div>
              </div>

              <div className="space-y-3 border-t ml-hairline pt-4">
                <div className="grid grid-cols-3 gap-1 rounded-xl bg-parchment-100 p-1">
                  {(["light", "warm", "dark"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => selectTheme(m)}
                      className={
                        "rounded-lg py-1.5 text-xs font-medium capitalize " +
                        (theme === m
                          ? "bg-surface text-ink-900 shadow-2xs"
                          : "text-ink-500")
                      }
                    >
                      {m}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border ml-hairline py-2.5 text-sm font-medium text-ink-700 hover:bg-parchment-100"
                >
                  <LogOut size={15} />
                  Sign out
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
