"use client";

import { CloudFog } from "lucide-react";

export type ApiConnectivity = "checking" | "online" | "offline";

export default function Header() {
  return (
    <header className="sticky top-0 z-30 border-b border-[var(--hairline)] bg-[var(--surface)]/90 backdrop-blur-xl">
      <div className="flex h-14 w-full min-w-0 items-center justify-between gap-3 px-4 sm:h-16 sm:px-6 lg:px-8">
        <a
          href="#main"
          className="flex min-h-11 shrink-0 items-center gap-2.5 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--primary)]"
          aria-label="Fog Mode home"
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--primary)] text-white shadow-sm sm:h-9 sm:w-9 sm:rounded-xl">
            <CloudFog size={19} strokeWidth={1.8} aria-hidden="true" />
          </span>
          <span className="whitespace-nowrap text-base font-semibold tracking-tight text-[var(--text-primary)] sm:text-lg">Fog Mode</span>
        </a>
      </div>
    </header>
  );
}