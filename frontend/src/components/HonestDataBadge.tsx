import type { ContextFactors, TripEvaluation } from "@/lib/api";
import { formatDuration } from "@/lib/formatDuration";

interface HonestDataBadgeProps {
  evaluation: TripEvaluation;
}

function displayDateWindow(factors?: ContextFactors, comparisonWindow?: ContextFactors["date_window"]): string {
  const window = factors?.date_window ?? comparisonWindow;
  if (typeof window === "string" && window.trim()) return window;
  if (window && typeof window === "object") {
    const start = window.start_date ?? window.start;
    const end = window.end_date ?? window.end;
    if (start && end) return `${start} – ${end}`;
  }
  return "Not supplied by the API";
}

function numericCount(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

export default function HonestDataBadge({ evaluation }: HonestDataBadgeProps) {
  const comparison = evaluation.historical_comparison;
  const factors = evaluation.context_factors ?? comparison.context_factors;
  const feedbackCount = evaluation.hist_samples ?? 0;
  const recoveredCount = numericCount(factors?.made_connection_count ?? factors?.recovered_count);
  const missedCount = numericCount(factors?.missed_connection_count ?? factors?.missed_count);
  const reportedOutcomeCount = recoveredCount !== undefined && missedCount !== undefined
    ? recoveredCount + missedCount
    : 0;
  const hasReportedOutcomes = reportedOutcomeCount > 0;
  const catchPct = evaluation.status === "STOPPED"
    ? 0
    : Math.max(0, Math.min(100, evaluation.reach_probability_pct));
  const recoveredPct = hasReportedOutcomes
    ? ((recoveredCount ?? 0) / reportedOutcomeCount) * 100
    : catchPct;
  const missedPct = hasReportedOutcomes ? 100 - recoveredPct : 100 - catchPct;
  const noEstimate = evaluation.status === "STOPPED" && !hasReportedOutcomes;
  const runs = factors?.recent_runs?.slice(0, 5) ?? [];
  const shownRuns = Array.from({ length: 5 }, (_, index) => runs[index]);
  const lowFeedback = feedbackCount < 5;

  return (
    <section className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface)] p-4 sm:p-5" aria-labelledby={`honest-data-${evaluation.status}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 id={`honest-data-${evaluation.status}`} className="text-sm font-semibold text-[var(--text-primary)]">Honest Data</h3>
          <p className="mt-1 text-[11px] leading-5 text-[var(--text-secondary)]">
            {lowFeedback ? "Seeded/fallback estimate · fewer than 5 user-reported outcomes" : "Curated priors plus user-reported history"}
          </p>
        </div>
        <span className="rounded-full border border-[var(--hairline)] bg-[var(--subtle)] px-2.5 py-1 text-[10px] font-semibold text-[var(--text-secondary)]">
          {comparison.source === "curated_winter_fog_prior" ? "Curated prior" : "Fallback estimate"}
        </span>
      </div>

      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        <p className="rounded-lg bg-[var(--subtle)] px-3 py-2 text-[11px] leading-5 text-[var(--text-secondary)]">
          <span className="font-semibold text-[var(--text-primary)]">Prior weight:</span> {comparison.sample_count} curated weight units; not verified live observations.
        </p>
        <p className="rounded-lg bg-[var(--subtle)] px-3 py-2 text-[11px] leading-5 text-[var(--text-secondary)]">
          <span className="font-semibold text-[var(--text-primary)]">Journey feedback:</span> {feedbackCount > 0 ? `${feedbackCount} record${feedbackCount === 1 ? "" : "s"}` : "No history yet"}
        </p>
        <p className="rounded-lg bg-[var(--subtle)] px-3 py-2 text-[11px] leading-5 text-[var(--text-secondary)] sm:col-span-2">
          <span className="font-semibold text-[var(--text-primary)]">Date window:</span> {displayDateWindow(factors, comparison.date_window)}
        </p>
        <p className="rounded-lg bg-[var(--subtle)] px-3 py-2 text-[11px] leading-5 text-[var(--text-secondary)] sm:col-span-2">
          <span className="font-semibold text-[var(--text-primary)]">Arrival prior:</span> p50 {formatDuration(comparison.p50_arrival_delta_min)} · p85 {formatDuration(comparison.p85_arrival_delta_min)} · p90 {formatDuration(comparison.p90_arrival_delta_min)}. {evaluation.recovery_outlook ?? "No recovery history yet."}
        </p>
      </div>

      <div className="mt-4">
        <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-[var(--text-secondary)]">
          <span>{noEstimate ? "Outcome split unavailable" : `${hasReportedOutcomes ? "Reported made connection" : "Estimated catch"} · ${Math.round(recoveredPct)}%`}</span>
          <span>{noEstimate ? "Monitoring ended" : `${hasReportedOutcomes ? "Reported missed" : "Estimated miss"} · ${Math.round(missedPct)}%`}</span>
        </div>
        <div
          className="mt-1.5 flex h-2.5 overflow-hidden rounded-full bg-[var(--red-surface)]"
          role="img"
          aria-label={hasReportedOutcomes
            ? `${recoveredCount} reported connections made and ${missedCount} reported missed`
            : evaluation.status === "STOPPED"
              ? "No current catch or missed estimate because monitoring has ended"
              : `Modelled estimate: ${Math.round(catchPct)} percent catch, ${Math.round(100 - catchPct)} percent miss; not observed outcomes`}
        >
          {noEstimate ? (
            <span className="h-full w-full bg-[var(--hairline)]" />
          ) : (
            <>
              <span className="h-full bg-[var(--green)] transition-[width]" style={{ width: `${recoveredPct}%` }} />
              <span className="h-full flex-1 bg-[var(--red)]" />
            </>
          )}
        </div>
        <p className="mt-1.5 text-[10px] leading-4 text-[var(--text-muted)]">
          {hasReportedOutcomes
            ? `Based on ${reportedOutcomeCount} reported outcomes.`
            : "Projection from the current buffer, not an observed recovery/missed-outcome split."}
        </p>
      </div>

      <div className="mt-4 overflow-x-auto rounded-lg border border-[var(--hairline)]">
        <table className="w-full min-w-[340px] text-left text-[10px]">
          <caption className="px-3 py-2 text-left font-semibold text-[var(--text-primary)]">Recent runs · up to 5 records</caption>
          <thead className="bg-[var(--subtle)] text-[var(--text-muted)]">
            <tr><th className="px-3 py-2 font-medium">Run</th><th className="px-3 py-2 font-medium">Date</th><th className="px-3 py-2 font-medium">Delay</th><th className="px-3 py-2 font-medium">Outcome</th></tr>
          </thead>
          <tbody>
            {shownRuns.map((run, index) => (
              <tr key={run?.run_id ?? `empty-${index}`} className="border-t border-[var(--hairline)] text-[var(--text-secondary)]">
                <td className="px-3 py-2">Run {index + 1}</td>
                <td className="px-3 py-2 tabular-nums">{run?.date ?? "—"}</td>
                <td className="px-3 py-2 tabular-nums">{run?.actual_delay_min === undefined ? "—" : formatDuration(run.actual_delay_min)}</td>
                <td className="px-3 py-2">{run ? (run.made_connection === undefined ? "Not reported" : run.made_connection ? "Made it" : "Missed") : "No individual record returned"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[10px] leading-4 text-[var(--text-muted)]">
        The API currently provides aggregate priors, not a dated window or individual run ledger; blank rows are intentionally not inferred.
      </p>
    </section>
  );
}