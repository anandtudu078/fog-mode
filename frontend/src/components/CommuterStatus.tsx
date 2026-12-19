import type { MonitoredTransfer } from "@/lib/journey";

const verdicts = {
  GREEN: { title: "Safe to connect", className: "status-green" },
  AMBER: { title: "Connection is tight", className: "status-amber" },
  RED: { title: "Connection at risk", className: "status-red" },
  STOPPED: { title: "Monitoring ended", className: "status-stopped" },
} as const;

interface CommuterStatusProps {
  transfer: MonitoredTransfer;
  index: number;
}

export default function CommuterStatus({ transfer, index }: CommuterStatusProps) {
  const { trip, evaluation } = transfer;
  const verdict = verdicts[evaluation.status];
  const atRisk = evaluation.status === "AMBER" || evaluation.status === "RED";
  const showTicketRules = atRisk || evaluation.effective_delay_min >= 180;

  return (
    <article className="surface-card min-w-0 p-5 sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.17em] text-[#8992a0]">
            Connection {index + 1} · {trip.junction}
          </p>
          <h2 className="mt-1.5 break-words text-xl font-semibold tracking-[-0.035em] text-[#111b2d] sm:text-[22px]">
            {verdict.title}
          </h2>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
          <span className={`rounded-full border px-3 py-1.5 text-[10px] font-bold tracking-[0.1em] ${verdict.className}`}>
            {evaluation.status}
          </span>
          <span
            className={`rounded-full border px-3 py-1.5 text-[10px] font-semibold tabular-nums ${verdict.className}`}
            aria-label={evaluation.status === "STOPPED"
              ? "No live reach estimate; monitoring ended"
              : `${evaluation.reach_probability_pct}% estimated chance of making the connection`}
          >
            {evaluation.status === "STOPPED"
              ? "No live estimate"
              : `${evaluation.reach_probability_pct}% estimate`}
          </span>
        </div>
      </div>

      <p className="mt-4 break-words text-sm leading-6 text-[#455166] [overflow-wrap:anywhere]">
        {evaluation.status === "STOPPED"
          ? "Monitoring has ended. Confirm current train and platform details with official sources."
          : evaluation.action}
      </p>

      {atRisk ? (
        <div className="mt-4 rounded-xl border border-[#f0dfc7] bg-[#fffbf5] px-4 py-3.5">
          <p className="text-xs font-semibold text-[#4d3920]">
            Backup train: {trip.leg2_train}
          </p>
          {showTicketRules && evaluation.ticket_rules.length > 0 ? (
            <div className="mt-2">
              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#785c36]">
                Ticket guidance
              </p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] leading-5 text-[#5e513f] [overflow-wrap:anywhere]">
                {evaluation.ticket_rules.map((rule) => <li key={rule} className="break-words">{rule}</li>)}
              </ul>
            </div>
          ) : null}
        </div>
      ) : showTicketRules && evaluation.ticket_rules.length > 0 ? (
        <div className="mt-4 rounded-xl border border-[#e8ebf0] bg-[#f7f8fa] px-4 py-3.5">
          <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#788396]">Ticket guidance</p>
          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] leading-5 text-[#657084] [overflow-wrap:anywhere]">
            {evaluation.ticket_rules.map((rule) => <li key={rule} className="break-words">{rule}</li>)}
          </ul>
        </div>
      ) : null}
    </article>
  );
}