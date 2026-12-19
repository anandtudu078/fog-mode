import assert from "node:assert/strict";
import test from "node:test";
import {
  applyScheduleAutofill,
  getTransferScheduleMetadata,
  inferArrivesDayOffset,
  normalizeStation,
  resolveTrainSchedule,
  TRAIN_SCHEDULES,
} from "../src/lib/trainSchedules.ts";

test("normalizes station names, aliases, and parenthetical codes", () => {
  assert.equal(normalizeStation("Howrah Junction (HWH)"), "HWH");
  assert.equal(normalizeStation("madhupur junction"), "MDP");
  assert.equal(normalizeStation("New Delhi · NDLS"), "NDLS");
});

test("resolves the exact train number and direction before considering the name", () => {
  const result = resolveTrainSchedule({
    train: "12301 · Howrah Rajdhani",
    from: "Howrah Junction (HWH)",
    to: "New Delhi",
  });
  assert.equal(result.schedule?.trainNumber, "12301");
  assert.equal(result.matchType, "train-number-route");
  assert.equal(result.schedule?.arrivesDayOffset, 1);
});

test("returns both Up and Down options for an ambiguous name-only query", () => {
  const result = resolveTrainSchedule({ train: "Howrah Rajdhani" });
  assert.equal(result.schedule, null);
  assert.deepEqual(result.candidates.map(({ trainNumber }) => trainNumber), ["12301", "12302"]);
});

test("uses the normalized name and complete route when no exact number is entered", () => {
  const result = resolveTrainSchedule({
    train: "Howrah Rajdhani",
    from: "New Delhi (NDLS)",
    to: "Howrah Junction (HWH)",
  });
  assert.equal(result.schedule?.trainNumber, "12302");
  assert.equal(result.matchType, "train-name-route");
});

test("does not guess a direction before both stations are known", () => {
  const result = resolveTrainSchedule({ train: "12301", from: "HWH" });
  assert.equal(result.schedule, null);
});

test("leaves unseeded special train numbers unmatched without throwing", () => {
  const result = resolveTrainSchedule({ train: "01234", from: "HWH", to: "NDLS" });
  assert.equal(result.schedule, null);
  assert.deepEqual(result.candidates, []);
});

test("infers next-day arrival when arrival clock time precedes departure", () => {
  assert.equal(inferArrivesDayOffset("22:15", "06:30"), 1);
  assert.equal(inferArrivesDayOffset("06:30", "22:15"), 0);
});

test("keeps dirty manual times while filling the untouched field for a changed key", () => {
  const schedule = TRAIN_SCHEDULES.find(({ trainNumber }) => trainNumber === "12301");
  assert.ok(schedule);
  const leg = {
    train: "12301",
    from: "HWH",
    to: "NDLS",
    departure: "18:00",
    arrival: "",
    arrivesDayOffset: 0,
    dirtyDeparts: true,
    dirtyArrives: false,
    lastAutofillKey: "old-key",
  };
  const updated = applyScheduleAutofill(leg, schedule);
  assert.equal(updated.departure, "18:00");
  assert.equal(updated.arrival, "10:05");
  assert.equal(updated.dirtyDeparts, true);
  assert.equal(updated.arrivesDayOffset, 1);
  assert.equal(applyScheduleAutofill(updated, schedule), updated);
});

test("calculates next-day transfer offsets and layover across chained legs", () => {
  const legs = [
    { departure: "16:50", arrival: "10:05", arrivesDayOffset: 1 },
    { departure: "12:15", arrival: "20:00", arrivesDayOffset: 0 },
    { departure: "08:00", arrival: "18:00", arrivesDayOffset: 0 },
  ];
  assert.deepEqual(getTransferScheduleMetadata(legs, 0), {
    leg1_arr_day_offset: 1,
    leg2_dep_day_offset: 1,
    layover_min: 130,
  });
  assert.deepEqual(getTransferScheduleMetadata(legs, 1), {
    leg1_arr_day_offset: 1,
    leg2_dep_day_offset: 2,
    layover_min: 720,
  });
});