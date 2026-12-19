import { ExternalLink, TrainFront } from "lucide-react";
import type { MonitoredTransfer } from "@/lib/journey";
import { normalizeStation, TRAIN_SCHEDULES } from "@/lib/trainSchedules";

interface PlanBAlternativesProps {
  transfer: MonitoredTransfer;
}

const searchPrompts = [
  { title: "Fastest recovery", hint: "Compare end-to-end arrival times" },
  { title: "Most reliable", hint: "Check current service history" },
  { title: "Budget / same day", hint: "Compare fare and date options" },
];

function departureMinutes(time: string): number {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

export default function PlanBAlternatives({ transfer }: PlanBAlternativesProps) {
  const stationCode = normalizeStation(transfer.trip.junction);
  const nextTrain = transfer.trip.leg2_train.trim().toLowerCase();
  const nextTrainNumber = nextTrain.match(/^\d{4,6}/)?.[0];
  const samples = TRAIN_SCHEDULES
    .filter((schedule) => schedule.from === stationCode)
    .filter((schedule) => schedule.trainNumber !== nextTrainNumber && schedule.trainName.toLowerCase() !== nextTrain)
    .sort((left, right) => departureMinutes(left.departs) - departureMinutes(right.departs))
    .slice(0, 3);

  return (
    <details className="group rounded-2xl border border-[var(--amber-border)] bg-[var(--amber-surface)]">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-xs font-semibold text-[var(--amber)] [&::-webkit-details-marker]:hidden">
        <span>Plan B · compare alternate trains</span>
        <span className="text-[10px] font-medium text-[var(--amber)]">Curated samples</span>
      </summary>
      <div className="border-t border-[var(--amber-border)] px-4 py-4">
        <p className="text-[10px] leading-5 text-[var(--text-primary)]">
          Seeded timetable suggestions only. They are not verified for your destination, travel date, live running, fare, or seat availability; confirm every detail on IRCTC.
        </p>
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          {searchPrompts.map((prompt, index) => {
            const sample = samples[index];
            return (
              <article key={prompt.title} className="min-w-0 rounded-xl border border-[var(--hairline)] bg-[var(--surface)] p-3">
                <p className="text-[10px] font-semibold text-[var(--amber)]">Search goal · {prompt.title}</p>
                <p className="mt-1 text-[10px] leading-4 text-[var(--text-muted)]">{prompt.hint}</p>
                {sample ? (
                  <div className="mt-3 border-t border-[var(--hairline)] pt-3">
                    <p className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-primary)]"><TrainFront size={13} aria-hidden="true" /> {sample.trainNumber} · {sample.trainName}</p>
                    <p className="mt-1 text-[10px] tabular-nums text-[var(--text-secondary)]">Seeded departure {sample.departs} · {sample.to}</p>
                  </div>
                ) : (
                  <p className="mt-3 border-t border-[var(--hairline)] pt-3 text-[10px] leading-4 text-[var(--text-secondary)]">
                    No matching sample schedule from this station in the local seed list.
                  </p>
                )}
                <a
                  href="https://www.irctc.co.in/nget/train-search"
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 inline-flex min-h-11 items-center gap-1.5 text-[10px] font-semibold text-[var(--primary)] underline-offset-2 hover:underline"
                >
                  Check on IRCTC <ExternalLink size={12} aria-hidden="true" />
                </a>
              </article>
            );
          })}
        </div>
      </div>
    </details>
  );
}