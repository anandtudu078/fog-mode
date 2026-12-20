export function formatDuration(minutes: number): string {
  if (!Number.isFinite(minutes)) return "—";

  const totalMinutes = Math.trunc(minutes);
  if (totalMinutes < 60) return `${totalMinutes} min`;

  const hours = Math.floor(totalMinutes / 60);
  const remainingMinutes = totalMinutes % 60;
  return remainingMinutes === 0 ? `${hours}h` : `${hours}h ${remainingMinutes}m`;
}