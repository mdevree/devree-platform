import { minute } from "./core";

// Use the same validated end for the time line and for the review queue.
// A user-entered duration is authoritative only after explicit confirmation.
export function callReview(input: {
  start: number;
  measuredEnd: number;
  now: number;
  dayEnd: number;
  contact: boolean;
  project: boolean;
  checked: boolean;
  correction?: {
    duration?: number;
    later?: boolean;
    confirmed?: boolean;
    noProject?: boolean;
  };
}) {
  const {
    start,
    measuredEnd,
    now,
    dayEnd,
    contact,
    project,
    checked,
    correction,
  } = input;
  const finish =
    correction?.confirmed && correction.duration
      ? start + correction.duration
      : measuredEnd;
  const end =
    Number.isSafeInteger(finish) &&
    finish > start &&
    finish <= Math.min(now, dayEnd) &&
    finish - start <= 12 * 60 * minute
      ? finish
      : 0;
  return {
    end,
    needsReview:
      !end ||
      !checked ||
      !contact ||
      !!correction?.later ||
      (!project && !(correction?.confirmed && correction.noProject)),
  };
}
