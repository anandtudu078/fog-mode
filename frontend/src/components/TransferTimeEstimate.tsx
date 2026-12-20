import type { TripEvaluation } from "@/lib/api";

const travelerLabels = {
  solo: "Solo",
  luggage: "Heavy luggage",
  family: "Family",
} as const;

const travelerMultipliers = {
  solo: 1,
  luggage: 1.35,
  family: 1.6,
} as const;

export default function TransferTimeEstimate({
  evaluation,
  junction,
}: {
  evaluation: TripEvaluation;
  junction: string;
}) {
  if (!Number.isFinite(evaluation.base_transfer_min) || !Number.isFinite(evaluation.transfer_time_min)) {
    return null;
  }

  const travelerType = evaluation.traveler_type ?? "solo";
  const stationCode = junction.match(/\(([A-Za-z0-9]+)\)\s*$/)?.[1]?.toUpperCase() ?? junction;

  return (
    <p className="break-words text-[11px] leading-5 text-[var(--text-secondary)] [overflow-wrap:anywhere]">
      Estimated platform change at <span className="font-semibold text-[var(--text-primary)]">{stationCode}</span>: {" "}
      <span className="font-semibold tabular-nums text-[var(--text-primary)]">{evaluation.transfer_time_min} min</span>
      {" "}({travelerLabels[travelerType]} · base <span className="tabular-nums">{evaluation.base_transfer_min} min</span> × {travelerMultipliers[travelerType]})
    </p>
  );
}