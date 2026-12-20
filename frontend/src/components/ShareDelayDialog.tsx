"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Copy, Download, X } from "lucide-react";
import Image from "next/image";
import QRCode from "qrcode";
import type { MonitoredTransfer } from "@/lib/journey";
import { formatDuration } from "@/lib/formatDuration";

interface ShareDelayDialogProps {
  transfer: MonitoredTransfer;
  open: boolean;
  onClose: () => void;
}

const statusColorTokens = {
  GREEN: "--green",
  AMBER: "--amber",
  RED: "--red",
  STOPPED: "--stopped",
} as const;

function shareUrl(transfer: MonitoredTransfer): string {
  const path = transfer.rescueUrl || `/trip/${encodeURIComponent(transfer.trip.trip_id)}`;
  return new URL(path, window.location.origin).toString();
}

export default function ShareDelayDialog({ transfer, open, onClose }: ShareDelayDialogProps) {
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const [downloadError, setDownloadError] = useState("");
  const url = useMemo(() => (typeof window === "undefined" ? "" : shareUrl(transfer)), [transfer]);
  const evaluation = transfer.evaluation;
  const updateText = [
    `Fog Mode connection check · ${transfer.trip.junction}`,
    `${evaluation.status}${evaluation.status === "STOPPED" ? "" : ` · ${evaluation.reach_probability_pct}% estimated catch chance`}`,
    `Margin ${formatDuration(evaluation.margin_min)} · effective delay ${formatDuration(evaluation.effective_delay_min)} · walk estimate ${formatDuration(evaluation.walk_time_min)}`,
    url,
    "Planning aid only — confirm live details with Indian Railways / NTES.",
  ].join("\n");

  useEffect(() => {
    if (!open || !url) return;
    let active = true;
    QRCode.toDataURL(url, { errorCorrectionLevel: "M", margin: 1, width: 220 })
      .then((dataUrl) => { if (active) setQrDataUrl(dataUrl); })
      .catch(() => { if (active) setQrDataUrl(""); });
    return () => { active = false; };
  }, [open, url]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  async function copyUpdate() {
    try {
      await navigator.clipboard.writeText(updateText);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  }

  async function downloadCard() {
    setDownloadError("");
    if (!qrDataUrl) {
      setDownloadError("The QR code is still loading. Please try again in a moment.");
      return;
    }
    try {
      const qrImage = document.createElement("img");
      qrImage.src = qrDataUrl;
      await new Promise<void>((resolve, reject) => {
        qrImage.onload = () => resolve();
        qrImage.onerror = () => reject(new Error("Could not load QR image."));
      });
      const canvas = document.createElement("canvas");
      canvas.width = 1080;
      canvas.height = 640;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Image export is not available in this browser.");
      const theme = getComputedStyle(document.documentElement);
      const color = (token: string) => theme.getPropertyValue(token).trim();
      context.fillStyle = color("--canvas");
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = color("--surface");
      context.beginPath();
      context.roundRect(32, 32, 1016, 576, 32);
      context.fill();
      context.fillStyle = color("--text-primary");
      context.font = "600 42px Arial, sans-serif";
      context.fillText("Fog Mode · Delay check", 76, 104);
      context.fillStyle = color("--text-muted");
      context.font = "24px Arial, sans-serif";
      context.fillText(transfer.trip.junction, 76, 148);
      context.drawImage(qrImage, 76, 194, 290, 290);
      context.fillStyle = color(statusColorTokens[evaluation.status]);
      context.font = "700 36px Arial, sans-serif";
      context.fillText(evaluation.status, 420, 246);
      context.fillStyle = color("--text-primary");
      context.font = "600 30px Arial, sans-serif";
      context.fillText(evaluation.status === "STOPPED" ? "Monitoring ended" : `${evaluation.reach_probability_pct}% estimated catch chance`, 420, 300);
      context.font = "24px Arial, sans-serif";
      context.fillStyle = color("--text-secondary");
      context.fillText(`Margin ${formatDuration(evaluation.margin_min)} · delay ${formatDuration(evaluation.effective_delay_min)}`, 420, 356);
      context.fillText(`Walk estimate ${formatDuration(evaluation.walk_time_min)}`, 420, 398);
      context.font = "18px Arial, sans-serif";
      context.fillStyle = color("--text-muted");
      context.fillText("Scan to open the shareable trip status", 420, 458);
      context.fillText("Planning aid only · confirm live details with Indian Railways / NTES", 76, 548);
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((result) => result ? resolve(result) : reject(new Error("Could not create PNG.")), "image/png");
      });
      const downloadUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = downloadUrl;
      anchor.download = `fog-mode-${transfer.trip.trip_id}.png`;
      anchor.click();
      URL.revokeObjectURL(downloadUrl);
    } catch (error) {
      setDownloadError(error instanceof Error ? error.message : "Could not download the image.");
    }
  }

  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(updateText)}`;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[var(--overlay)] p-0 backdrop-blur-sm sm:items-center sm:p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="share-delay-title" className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-[var(--hairline)] bg-[var(--surface)] p-5 shadow-2xl sm:rounded-3xl sm:p-7">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="eyebrow">Shareable trip card</p>
            <h2 id="share-delay-title" className="mt-1 text-xl font-semibold tracking-[-0.03em] text-[var(--text-primary)]">Delay check · {transfer.trip.junction}</h2>
          </div>
          <button type="button" onClick={onClose} className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--subtle)]" aria-label="Close share card"><X size={18} aria-hidden="true" /></button>
        </div>

        <div className="mt-5 grid gap-4 rounded-2xl border border-[var(--hairline)] bg-[var(--subtle)] p-4 sm:grid-cols-[1fr_auto] sm:items-center">
          <div className="min-w-0">
            <span className={`rounded-full border px-2.5 py-1 text-[10px] font-bold tracking-[0.08em] status-${evaluation.status.toLowerCase()}`}>{evaluation.status}</span>
            <p className="mt-3 text-2xl font-semibold tabular-nums tracking-[-0.04em] text-[var(--text-primary)]">
              {evaluation.status === "STOPPED" ? "Monitoring ended" : `${evaluation.reach_probability_pct}% estimated catch`}
            </p>
            <p className="mt-1 text-xs leading-5 text-[var(--text-secondary)]">Margin {formatDuration(evaluation.margin_min)} · delay {formatDuration(evaluation.effective_delay_min)} · walk {formatDuration(evaluation.walk_time_min)}</p>
            <a href={url} className="mt-2 block break-all text-[10px] text-[var(--primary)] underline [overflow-wrap:anywhere]">{url}</a>
          </div>
          <div className="mx-auto grid size-[180px] place-items-center rounded-xl border border-[var(--hairline)] bg-[var(--surface)] p-2 sm:mx-0" aria-label="QR code for this trip">
            {qrDataUrl ? <Image src={qrDataUrl} alt={`QR code linking to ${url}`} width={164} height={164} unoptimized className="size-full" /> : <span className="text-center text-[10px] text-[var(--text-muted)]">Preparing QR code…</span>}
          </div>
        </div>
        <p className="mt-3 text-[10px] leading-5 text-[var(--text-muted)]">Fog Mode is a planning aid. Confirm current train and platform details with official Indian Railways / NTES sources.</p>

        <div className="mt-4 grid gap-2 sm:grid-cols-3">
          <button type="button" onClick={() => void copyUpdate()} className="secondary-button share-button min-h-11 w-full">
            {copyState === "copied" ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
            {copyState === "copied" ? "Text copied" : "Copy Text Update"}
          </button>
          <a href={whatsappUrl} target="_blank" rel="noreferrer" className="secondary-button share-button min-h-11 w-full">Share on WhatsApp</a>
          <button type="button" onClick={() => void downloadCard()} className="secondary-button share-button min-h-11 w-full"><Download size={15} aria-hidden="true" />Download PNG</button>
        </div>
        {copyState === "failed" ? <p role="alert" className="mt-2 text-[11px] text-[var(--red)]">Could not copy the text; check clipboard permissions.</p> : null}
        {downloadError ? <p role="alert" className="mt-2 text-[11px] text-[var(--red)]">{downloadError}</p> : null}
      </section>
    </div>
  );
}