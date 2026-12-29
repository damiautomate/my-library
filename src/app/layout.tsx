import type { Metadata, Viewport } from "next";
import {
  Plus_Jakarta_Sans,
  Lora,
  JetBrains_Mono,
} from "next/font/google";
import { Suspense } from "react";
import { AuthProvider } from "@/contexts/AuthContext";
import { LibraryKeeperWidget } from "@/components/library/LibraryKeeperWidget";
import { PwaRegistrar } from "@/components/pwa/PwaRegistrar";
import { NavigationProgress } from "@/components/ui/NavigationProgress";
import "./globals.css";

const jakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-sans-ui",
  display: "swap",
});

const lora = Lora({
  subsets: ["latin"],
  style: ["normal", "italic"],
  variable: "--font-serif-display",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono-code",
  display: "swap",
});

export const metadata: Metadata = {
  title: "My Library Studio",
  description:
    "Your personal reading studio — free neural voices, book prescriptions, daily rhythm, sprints, and life growth.",
  manifest: "/manifest.json",
  icons: {
    icon: "/icon.svg",
    apple: "/icon.svg",
  },
  appleWebApp: {
    capable: true,
    title: "My Library",
    statusBarStyle: "default",
  },
};

export const viewport: Viewport = {
  themeColor: "#F6F7FB",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

const FOUC_THEME_SCRIPT = `try{var t=localStorage.getItem("ml-theme");var mode=(t==="dark"||t==="warm"||t==="light")?t:"light";document.documentElement.dataset.theme=mode;var m=document.querySelector('meta[name="color-scheme"]');if(m)m.content=(mode==="dark")?"dark":"light";var p=localStorage.getItem("ml-paper-tint");if(p)document.documentElement.dataset.paperTint=p;}catch(e){}`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      data-theme="light"
      suppressHydrationWarning
      className={`${jakartaSans.variable} ${lora.variable} ${jetbrainsMono.variable}`}
    >
      <head>
        <meta name="color-scheme" content="light" />
        <script dangerouslySetInnerHTML={{ __html: FOUC_THEME_SCRIPT }} />
      </head>
      <body className="font-sans text-ink-900 antialiased">
        <PwaRegistrar />
        <Suspense fallback={null}>
          <NavigationProgress />
        </Suspense>
        <AuthProvider>
          {children}
          <LibraryKeeperWidget />
        </AuthProvider>
      </body>
    </html>
  );
}
