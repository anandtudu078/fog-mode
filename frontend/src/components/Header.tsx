"use client";

import { CloudFog } from "lucide-react";

export type ApiConnectivity = "checking" | "online" | "offline";

interface HeaderProps {
  connectivity: ApiConnectivity;
  latencyMs?: number;
}

export default function Header({ connectivity, latencyMs }: HeaderProps) {
  const statusText = connectivity === "checking"
    ? "Checking AWS"
    : connectivity === "online"
      ? "AWS reachable"
      : "AWS unavailable";

  return (
    <header className="sticky top-0 z-30 border-b border-white/70 bg-white/80 backdrop-blur-xl">
      <div className="mx-auto flex min-h-[68px] w-full min-w-0 max-w-6xl items-center justify-between gap-3 px-4 sm:px-8">
        <a
          href="#main"
          className="flex min-h-11 min-w-0 items-center gap-2.5 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#263246]"
          aria-label="Fog Mode home"
        >
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#0b1220] text-white shadow-sm">
            <CloudFog size={19} strokeWidth={1.8} aria-hidden="true" />
          </span>
          <span className="text-[16px] font-semibold tracking-[-0.035em] text-[#0b1220]">Fog Mode</span>
        </a>

        <div className="flex items-center gap-2 rounded-full border border-[#e7eaf0] bg-white/85 px-3 py-2 text-[10px] font-medium text-[#687386] shadow-[0_2px_8px_rgb(11_18_32/3%)] sm:gap-2.5 sm:px-3.5 sm:text-xs" aria-live="polite">
          <span
            className={`size-2 shrink-0 rounded-full ${connectivity === "online" ? "bg-emerald-500" : connectivity === "offline" ? "bg-rose-500" : "animate-pulse bg-amber-400"}`}
            aria-hidden="true"
          />
          <span className="sr-only">{statusText} · </span>
          <span className="whitespace-nowrap tabular-nums">ap-south-1 · {latencyMs === undefined ? "—" : `${latencyMs} ms`}</span>
        </div>
      </div>
    </header>
  );
}