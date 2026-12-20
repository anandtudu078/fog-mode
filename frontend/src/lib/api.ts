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
  traveler_type?: TravelerType;
  base_transfer_min?: number;
  transfer_time_min?: number;
  active?: boolean;
  status?: TripEvaluation["status"];
  margin_min?: number;
  corridor?: string;
  remaining_distance_km?: number;
}

export type TravelerProfile = "solo" | "heavy_luggage" | "family_elderly";
export type TravelerType = "solo" | "luggage" | "family";

export interface JunctionWeather {
  fog_level: "FOG_DENSE" | "FOG_MODERATE" | "CLEAR" | "UNKNOWN";
  fog_multiplier: number;
  visibility_m: number | null;
  weather_code: number | null;
  temperature_c: number | null;
  cloud_cover_pct: number | null;
}

export interface RailRadarTrain {
  train_number: string;
  train_name: string;
  departure_time?: string | null;
  arrival_time?: string | null;
  status: string;
}

export interface TrainsBetweenResponse {
  from: string;
  to: string;
  date: string;
  trains: RailRadarTrain[];
  source: "railradar_live" | "stored_fallback";
  message?: string | null;
}

export interface HistoricalComparison {
  matched_bucket_ids: string[];
  match_basis: string;
  remaining_distance_km?: number | null;
  historical_expected_delay_mins: number;
  remaining_distance_pace_delta: number;
  p50_arrival_delta_min: number;
  p85_arrival_delta_min: number;
  p90_arrival_delta_min: number;
  sample_count: number;
  on_time_probability: number;
  comparison_summary: string;
  source: string;
  date_window?: string | { start?: string; end?: string; start_date?: string; end_date?: string };
  context_factors?: ContextFactors;
}

export interface ContextFactors {
  date_window?: string | { start?: string; end?: string; start_date?: string; end_date?: string };
  recovered_count?: number;
  missed_count?: number;
  made_connection_count?: number;
  missed_connection_count?: number;
  recent_runs?: Array<{
    run_id?: string | number;
    date?: string;
    actual_delay_min?: number;
    made_connection?: boolean;
  }>;
}

export interface PlatformHistory {
  station_code: string;
  nsg_tier: string;
  luggage_or_family: boolean;
  p50_crossing_min: number;
  p85_crossing_min: number;
  sample_count: number;
  source: string;
}

export interface ChartBreakdown {
  layover_mins: number;
  predicted_arrival_delay: number;
  predicted_cross_mins: number;
  occasion_crowd_mins: number;
  stale_buffer_mins: number;
  remaining_buffer: number;
}

export interface TripEvaluation {
  status: "GREEN" | "AMBER" | "RED" | "STOPPED";
  corridor_used: string;
  projected_final_delay: number;
  recovery_credit_min: number;
  historical_confidence: "High" | "Medium" | "Low";
  reach_probability_pct: number;
  chart_breakdown: ChartBreakdown;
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
  effective_buffer: number;
  effective_buffer_breakdown: {
    scheduled_transfer_min: number;
    arrival_delay_min: number;
    stale_uncertainty_min: number;
    platform_crossing_min: number;
  };
  historical_comparison: HistoricalComparison;
  platform_history: PlatformHistory;
  historical_platform_cross_mins: { p50: number; p85: number };
  historical_expected_delay_mins: number;
  remaining_distance_pace_delta: number;
  on_time_probability: number;
  comparison_summary: string;
  context_factors?: ContextFactors;
  traveler_type: TravelerType;
  base_transfer_min: number;
  transfer_time_min: number;
}

export interface AlertSummary {
  alert_email_masked?: string | null;
  alert_phone_masked?: string | null;
  email?: string | null;
  phone?: string | null;
  email_status?: string;
  sms_status?: string;
  phone_status?: string;
  email_subscription_status?: string;
}

export interface CreateTripInput {
  junction: string;
  nsg_tier: string;
  leg1_train: string;
  leg2_train: string;
  route_legs?: Array<{
    from: string;
    to: string;
    train_number: string;
  }>;
  leg1_arr: string;
  leg2_dep: string;
  traveler_profile: TravelerProfile;
  traveler_type: TravelerType;
  alert_email?: string;
  alert_phone?: string;
  schedule_metadata?: {
    leg1_arr_day_offset: number;
    leg2_dep_day_offset: number;
    layover_min: number;
  };
  corridor?: string;
  remaining_distance_km?: number;
}

export interface CreateTripResponse {
  trip_id: string;
  trip: Trip;
  evaluation: TripEvaluation;
  weather: JunctionWeather;
  sns_alert_sent: boolean;
  email_confirmation_sent: boolean;
  alert_summary?: AlertSummary;
  rescue_url?: string;
  historical_comparison: HistoricalComparison;
  platform_history: PlatformHistory;
  reach_probability_pct: number;
  chart_breakdown: ChartBreakdown;
  corridor_used: string;
  projected_final_delay: number;
  historical_confidence: "High" | "Medium" | "Low";
  traveler_type: TravelerType;
  base_transfer_min: number;
  transfer_time_min: number;
  request_id?: string;
}

export interface TripStatusResponse {
  trip_id: string;
  trip: Trip;
  evaluation: TripEvaluation;
  weather: JunctionWeather;
  data_source?: string;
  sns_alert_sent?: boolean;
  alert_summary?: AlertSummary;
  rescue_url?: string;
  historical_comparison: HistoricalComparison;
  platform_history: PlatformHistory;
  reach_probability_pct: number;
  chart_breakdown: ChartBreakdown;
  corridor_used: string;
  projected_final_delay: number;
  historical_confidence: "High" | "Medium" | "Low";
  traveler_type: TravelerType;
  base_transfer_min: number;
  transfer_time_min: number;
  request_id?: string;
}

export interface SimulateDelayInput {
  trip_id: string;
  leg1_delay_min: number;
  last_ping_age_min: number;
  traveler_profile?: TravelerProfile;
  traveler_type?: TravelerType;
}

export interface SimulateDelayResponse {
  trip_id: string;
  old_status: TripEvaluation["status"];
  new_status: TripEvaluation["status"];
  sns_alert_sent: boolean;
  evaluation: TripEvaluation;
  weather: JunctionWeather;
  alert_summary?: AlertSummary;
  rescue_url?: string;
  historical_comparison: HistoricalComparison;
  platform_history: PlatformHistory;
  reach_probability_pct: number;
  chart_breakdown: ChartBreakdown;
  corridor_used: string;
  projected_final_delay: number;
  historical_confidence: "High" | "Medium" | "Low";
  traveler_type: TravelerType;
  base_transfer_min: number;
  transfer_time_min: number;
  request_id?: string;
}

export interface StopTripResponse {
  trip_id: string;
  status: "STOPPED";
  active: boolean;
  corridor_used?: string;
  projected_final_delay?: number;
  historical_confidence?: "High" | "Medium" | "Low";
  traveler_type?: TravelerType;
  base_transfer_min?: number;
  transfer_time_min?: number;
  alert_summary?: AlertSummary;
  rescue_url?: string;
  request_id?: string;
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
  tripId: string | null | undefined,
  live = false,
): Promise<TripStatusResponse | undefined> {
  const validTripId = tripId?.trim();
  if (!validTripId) return Promise.resolve(undefined);

  const query = `?trip_id=${encodeURIComponent(validTripId)}${live ? "&live=1" : ""}`;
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

export function getTrainsBetween(
  from: string,
  to: string,
  date: string,
  signal?: AbortSignal,
): Promise<TrainsBetweenResponse> {
  const fromCode = from.trim().toUpperCase();
  const toCode = to.trim().toUpperCase();
  if (!/^[A-Z0-9]{2,6}$/.test(fromCode) || !/^[A-Z0-9]{2,6}$/.test(toCode)) {
    return Promise.reject(new Error("Enter valid From and Destination station codes."));
  }

  const query = new URLSearchParams({ from: fromCode, to: toCode, date });
  return request<unknown>(`/trains/between?${query.toString()}`, {
    cache: "no-store",
    signal,
  }).then((payload) => {
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return { from: fromCode, to: toCode, date, trains: [], source: "stored_fallback" };
    }

    const result = payload as Partial<TrainsBetweenResponse>;
    const responseFrom = typeof result.from === "string" ? result.from.trim().toUpperCase() : "";
    const responseTo = typeof result.to === "string" ? result.to.trim().toUpperCase() : "";
    const matchesRequestedRoute = responseFrom === fromCode && responseTo === toCode;
    const trains = matchesRequestedRoute && Array.isArray(result.trains)
      ? result.trains.filter((train): train is RailRadarTrain =>
          Boolean(train)
          && typeof train.train_number === "string"
          && typeof train.train_name === "string"
          && typeof train.status === "string",
        )
      : [];

    return {
      from: fromCode,
      to: toCode,
      date: typeof result.date === "string" ? result.date : date,
      trains,
      source: result.source === "railradar_live" ? "railradar_live" : "stored_fallback",
      ...(!matchesRequestedRoute
        ? { message: "The train service returned a different route." }
        : typeof result.message === "string" ? { message: result.message } : {}),
    };
  });
}
