"use client";

import { CloudFog } from "lucide-react";

export type ApiConnectivity = "checking" | "online" | "offline";

interface HeaderProps {
  compact?: boolean;
}

export default function Header({ compact = false }: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-[var(--hairline)] bg-[var(--surface)]/90 backdrop-blur-xl">
      <div className={`mx-auto flex w-full min-w-0 max-w-6xl items-center justify-between gap-3 px-4 sm:px-8 ${compact ? "min-h-14" : "min-h-[68px]"}`}>
        <a
          href="#main"
          className="flex min-h-11 min-w-0 items-center gap-2.5 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--primary)]"
          aria-label="Fog Mode home"
        >
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[var(--primary)] text-white shadow-sm">
            <CloudFog size={19} strokeWidth={1.8} aria-hidden="true" />
          </span>
          <span className="text-[16px] font-semibold tracking-[-0.035em] text-[var(--text-primary)]">Fog Mode</span>
        </a>
      </div>
    </header>
  );
}