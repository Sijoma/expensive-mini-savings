// Stopping the discharge by hand for a set time (binary_sensor.ems_entladestopp, ems.entladung_stoppen).

import { time, toMs, when } from "./format";
import type { HassEntity } from "./types";

/** One-tap durations in minutes. */
export const PRESETS = [30, 60, 120, 180];
export const MIN_MINUTES = 15;
export const MAX_MINUTES = 24 * 60;
export const CUSTOM_START = 240;

/** "30 min", "1 h", "1 h 30 min". */
export function durationLabel(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (!h) return `${rest} min`;
  return rest ? `${h} h ${rest} min` : `${h} h`;
}

/** Remaining time, rounded up to whole minutes (a stop with 20 s left still says "1 min"). */
export function remainingMinutes(untilMs: number, now = Date.now()): number {
  return Math.max(0, Math.ceil((untilMs - now) / 60_000));
}

/** Steps of the custom duration: 15 min up to 2 h, 30 min up to 6 h, then whole hours up to 24 h. */
export function stepDuration(minutes: number, direction: 1 | -1): number {
  const step = (m: number) => (m < 120 ? 15 : m < 360 ? 30 : 60);
  const next = direction > 0 ? minutes + step(minutes) : minutes - step(minutes - 1);
  return Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, next));
}

export interface StopState {
  since: number;
  until: number;
}

/** The running stop, or null (also when its end has passed and the entity did not update yet). */
export function runningStop(entity: HassEntity | undefined, now = Date.now()): StopState | null {
  if (entity?.state !== "on") return null;
  const since = toMs(entity.attributes.seit);
  const until = toMs(entity.attributes.bis);
  return since != null && until != null && until > now ? { since, until } : null;
}

/** Service data for ems.entladung_stoppen. */
export const stopData = (minutes: number) => ({
  dauer: { hours: Math.floor(minutes / 60), minutes: minutes % 60, seconds: 0 },
});

/** The end of a stop: "14:30" today, "morgen 03:30" after midnight. */
export function endLabel(ms: number, now = Date.now()): string {
  return new Date(ms).toDateString() === new Date(now).toDateString() ? time(ms) : when(ms, now);
}
