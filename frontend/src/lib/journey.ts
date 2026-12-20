import type { AlertSummary, JunctionWeather, Trip, TripEvaluation } from "@/lib/api";

export interface MonitoredTransfer {
  trip: Trip;
  evaluation: TripEvaluation;
  weather?: JunctionWeather;
  alertSummary?: AlertSummary;
  emailConfirmationSent?: boolean;
  rescueUrl?: string;
  dataSource?: string;
  requestId?: string;
  alertMessage: string;
  liveError?: string;
}

export function getAlertMessage(
  sent: boolean,
  oldStatus: string,
  newStatus: string,
): string {
  if (sent) return "Email alert sent";
  if (oldStatus === newStatus && (newStatus === "AMBER" || newStatus === "RED")) {
    return "Duplicate suppressed";
  }
  return "Alerts on change only";
}

export function isTripActive(trip: Trip): boolean {
  return trip.active !== false && trip.status !== "STOPPED";
}