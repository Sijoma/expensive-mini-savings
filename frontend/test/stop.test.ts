import { describe, expect, it } from "vitest";
import { durationLabel, endLabel, remainingMinutes, runningStop, stepDuration, stopData } from "../src/stop";
import type { HassEntity } from "../src/types";

const NOW = Date.parse("2026-12-06T14:00:00+01:00");

function entity(state: string, seit?: string, bis?: string): HassEntity {
  return { entity_id: "binary_sensor.ems_entladestopp", state, attributes: { seit, bis }, last_changed: "", last_updated: "" };
}

describe("manual stop", () => {
  it("names durations in hours and minutes", () => {
    expect(durationLabel(30)).toBe("30 min");
    expect(durationLabel(60)).toBe("1 h");
    expect(durationLabel(90)).toBe("1 h 30 min");
    expect(durationLabel(24 * 60)).toBe("24 h");
  });

  it("rounds the remaining time up to whole minutes", () => {
    expect(remainingMinutes(NOW + 20_000, NOW)).toBe(1);
    expect(remainingMinutes(NOW + 47 * 60_000, NOW)).toBe(47);
    expect(remainingMinutes(NOW - 1, NOW)).toBe(0);
  });

  it("steps the custom duration finer for short stops and stays in range", () => {
    expect(stepDuration(15, -1)).toBe(15);
    expect(stepDuration(15, 1)).toBe(30);
    expect(stepDuration(120, 1)).toBe(150);
    expect(stepDuration(120, -1)).toBe(105);
    expect(stepDuration(360, 1)).toBe(420);
    expect(stepDuration(360, -1)).toBe(330);
    expect(stepDuration(24 * 60, 1)).toBe(24 * 60);
  });

  it("reads the running stop from the entity", () => {
    const on = entity("on", "2026-12-06T13:30:00+01:00", "2026-12-06T14:30:00+01:00");
    expect(runningStop(on, NOW)).toEqual({
      since: Date.parse("2026-12-06T13:30:00+01:00"),
      until: Date.parse("2026-12-06T14:30:00+01:00"),
    });
    expect(runningStop(on, Date.parse("2026-12-06T14:30:00+01:00"))).toBeNull();
    expect(runningStop(entity("off"), NOW)).toBeNull();
    expect(runningStop(undefined, NOW)).toBeNull();
  });

  it("sends the duration as hours and minutes", () => {
    expect(stopData(90)).toEqual({ dauer: { hours: 1, minutes: 30, seconds: 0 } });
  });
});

describe("endLabel", () => {
  it("says the time today and the day after midnight", () => {
    expect(endLabel(Date.parse("2026-12-06T15:30:00+01:00"), NOW)).toBe("15:30");
    expect(endLabel(Date.parse("2026-12-07T03:30:00+01:00"), NOW)).toBe("morgen 03:30");
  });
});
