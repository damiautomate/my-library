import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy Policy — My Library Studio",
  description:
    "Privacy Policy for My Library Studio and its WhatsApp Reading & Accountability Coach integration.",
};

export default function PrivacyPolicyPage() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-12 text-ink-900">
      <div className="space-y-6">
        <header className="space-y-2 border-b ml-hairline pb-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-oxblood-700">
            My Library Studio
          </p>
          <h1 className="font-display text-3xl font-semibold tracking-tight">
            Privacy Policy
          </h1>
          <p className="text-xs text-ink-500">Last updated: December 2026</p>
        </header>

        <section className="space-y-2 text-sm leading-relaxed text-ink-700">
          <h2 className="text-base font-semibold text-ink-900">
            1. Information We Process
          </h2>
          <p>
            My Library Studio is a private personal reading library and
            accountability application. When you connect your WhatsApp number to
            the AI Accountability Coach, we process only the phone number you
            explicitly save in your profile, the text or voice messages you send
            to your personal Coach number, and your reading progress, highlights,
            and action items stored in your private account.
          </p>
        </section>

        <section className="space-y-2 text-sm leading-relaxed text-ink-700">
          <h2 className="text-base font-semibold text-ink-900">
            2. How Messages &amp; Voice Notes Are Used
          </h2>
          <p>
            Messages and voice notes sent via WhatsApp Cloud API are processed
            strictly to generate personalized reading accountability replies and
            sync your coaching thread with your My Library Studio account. We
            never sell, rent, or share your personal data or messages with third
            parties for advertising.
          </p>
        </section>

        <section className="space-y-2 text-sm leading-relaxed text-ink-700">
          <h2 className="text-base font-semibold text-ink-900">
            3. Data Retention &amp; Deletion
          </h2>
          <p>
            You may remove your WhatsApp phone number at any time inside My
            Library Studio → Coach → WhatsApp AI, or request deletion of your
            account and message history by contacting the library administrator.
          </p>
        </section>
      </div>
    </main>
  );
}
