export interface Trip {
  trip_id: string;
  junction: string;
  nsg_tier: string;
  leg1_train: string;
  leg2_train: string;
  leg1_arr_min?: number;
  leg2_dep_min?: number;
  leg1_delay_min: number;
  last_ping_age_min: number;
  fog_density: string;
  traveler_profile: string;
  active?: boolean;
  status?: TripEvaluation["status"];
  margin_min?: number;
}

export interface TripEvaluation {
  status: "GREEN" | "AMBER" | "RED" | "STOPPED";
  margin_min: number;
  walk_time_min: number;
  stale_buffer_min: number;
  effective_delay_min: number;
  patchy_data_note: string;
  action: string;
  ticket_rules: string[];
  crowd_forecast?: "Quiet" | "Busy" | "Packed" | "No history yet";
  hist_samples?: number;
  hist_avg_delay_min?: number | null;
  recovery_outlook?: string;
  confidence?: "High" | "Moderate" | "Low";
  crowd_samples?: number;
  external_avg_delay_min?: number | null;
}

export interface CreateTripInput {
  junction: string;
  nsg_tier: string;
  leg1_train: string;
  leg2_train: string;
  leg1_arr: string;
  leg2_dep: string;
  traveler_profile: string;
}

export interface CreateTripResponse {
  trip_id: string;
  trip: Trip;
  evaluation: TripEvaluation;
  sns_alert_sent: boolean;
}

export interface TripStatusResponse {
  trip_id: string;
  trip: Trip;
  evaluation: TripEvaluation;
  data_source?: string;
  sns_alert_sent?: boolean;
}

export interface SimulateDelayInput {
  trip_id: string;
  leg1_delay_min: number;
  last_ping_age_min: number;
}

export interface SimulateDelayResponse {
  trip_id: string;
  old_status: TripEvaluation["status"];
  new_status: TripEvaluation["status"];
  sns_alert_sent: boolean;
  evaluation: TripEvaluation;
}

export interface StopTripResponse {
  trip_id: string;
  status: "STOPPED";
  active: boolean;
}

export interface FeedbackInput {
  trip_id: string;
  actual_delay_min: number;
  recovered_min: number;
  walk_time_min: number;
  crowd_level: "Quiet" | "Busy" | "Packed";
  day_type: "weekday" | "weekend" | "holiday";
  made_connection: boolean;
}

export interface FeedbackResponse {
  trip_id: string;
  feedback_saved: boolean;
}

const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/+$/, "");

export async function checkApiReachability(): Promise<{
  reachable: boolean;
  latencyMs: number | null;
}> {
  if (!API_BASE_URL) return { reachable: false, latencyMs: null };

  const startedAt = performance.now();
  try {
    const response = await fetch(`${API_BASE_URL}/status`, { cache: "no-store" });
    const latencyMs = Math.round(performance.now() - startedAt);
    return {
      reachable: response.ok || response.status === 400,
      latencyMs,
    };
  } catch {
    return { reachable: false, latencyMs: null };
  }
}

function errorMessage(payload: unknown): string | undefined {
  if (
    typeof payload === "object" &&
    payload !== null &&
    "error" in payload &&
    typeof payload.error === "string"
  ) {
    return payload.error;
  }
  return undefined;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  if (!API_BASE_URL) {
    throw new Error("Set NEXT_PUBLIC_API_BASE_URL to your API Gateway URL.");
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json" },
  });

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error("The API returned an invalid response.");
  }

  if (!response.ok) {
    throw new Error(
      errorMessage(payload) ?? `The API request failed (${response.status}).`,
    );
  }

  return payload as T;
}

export function createTrip(input: CreateTripInput): Promise<CreateTripResponse> {
  return request<CreateTripResponse>("/trip", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function stopTrip(tripId: string): Promise<StopTripResponse> {
  return request<StopTripResponse>("/stop-trip", {
    method: "POST",
    body: JSON.stringify({ trip_id: tripId }),
  });
}

export function submitFeedback(input: FeedbackInput): Promise<FeedbackResponse> {
  return request<FeedbackResponse>("/feedback", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function getTripStatus(
  tripId: string,
  live = false,
): Promise<TripStatusResponse> {
  const query = `?trip_id=${encodeURIComponent(tripId)}${live ? "&live=1" : ""}`;
  return request<TripStatusResponse>(`/status${query}`);
}

export function simulateTripDelay(
  input: SimulateDelayInput,
): Promise<SimulateDelayResponse> {
  return request<SimulateDelayResponse>("/simulate-delay", {
    method: "POST",
    body: JSON.stringify(input),
  });
}
