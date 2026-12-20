import type { JunctionWeather } from "@/lib/api";

interface WeatherFogBadgeProps {
  weather?: JunctionWeather;
}

function visibilityLabel(visibilityM: number): string {
  if (visibilityM < 1000) return `${visibilityM} m`;
  const kilometers = visibilityM / 1000;
  return `${Number.isInteger(kilometers) ? kilometers : kilometers.toFixed(1)} km`;
}

export default function WeatherFogBadge({ weather }: WeatherFogBadgeProps) {
  if (!weather || weather.fog_level === "UNKNOWN") return null;

  const fogLabel = {
    FOG_DENSE: "Dense Fog",
    FOG_MODERATE: "Moderate Fog",
    CLEAR: "Clear",
  }[weather.fog_level];
  const tone = {
    FOG_DENSE: "border-[var(--red-border)] bg-[var(--red-surface)] text-[var(--red)]",
    FOG_MODERATE: "border-[var(--amber-border)] bg-[var(--amber-surface)] text-[var(--amber)]",
    CLEAR: "border-[var(--green-border)] bg-[var(--green-surface)] text-[var(--green)]",
  }[weather.fog_level];

  return (
    <span className={`inline-flex max-w-full flex-wrap items-center gap-x-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${tone}`}>
      <span>{fogLabel}</span>
      {weather.visibility_m !== null ? (
        <span className="tabular-nums">· {visibilityLabel(weather.visibility_m)}</span>
      ) : null}
      {weather.temperature_c !== null ? (
        <span className="tabular-nums">· {weather.temperature_c.toFixed(1)}°C</span>
      ) : null}
    </span>
  );
}