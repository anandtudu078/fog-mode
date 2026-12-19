export interface Suggestion {
  value: string;
  label: string;
}

export const STATION_SUGGESTIONS: Suggestion[] = [
  { value: "New Delhi (NDLS)", label: "New Delhi · NDLS" },
  { value: "Kanpur Central (CNB)", label: "Kanpur Central · CNB" },
  { value: "Prayagraj Junction (PRYJ)", label: "Prayagraj Junction · PRYJ" },
  { value: "Varanasi Junction (BSB)", label: "Varanasi Junction · BSB" },
  { value: "Howrah Junction (HWH)", label: "Howrah Junction · HWH" },
  { value: "Patna Junction (PNBE)", label: "Patna Junction · PNBE" },
  { value: "Lucknow Charbagh (LKO)", label: "Lucknow Charbagh · LKO" },
  { value: "Jaipur Junction (JP)", label: "Jaipur Junction · JP" },
];

export const TRAIN_SUGGESTIONS: Suggestion[] = [
  { value: "12301", label: "12301 · Howrah Rajdhani" },
  { value: "12952", label: "12952 · Mumbai Rajdhani" },
  { value: "12002", label: "12002 · Shatabdi Express" },
  { value: "12560", label: "12560 · Shiv Ganga Express" },
  { value: "12310", label: "12310 · Rajendra Nagar Express" },
];