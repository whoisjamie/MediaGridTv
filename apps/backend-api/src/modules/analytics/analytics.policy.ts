import { AnalyticsInvalidRangeError } from "./analytics.errors";
import type { AnalyticsRange } from "./analytics.types";

const maxRangeMs = 366 * 24 * 60 * 60 * 1_000;

export function assertAnalyticsRange(range: AnalyticsRange): void {
  if (range.from.getTime() >= range.to.getTime()) {
    throw new AnalyticsInvalidRangeError("Analytics start time must be before end time.");
  }

  if (range.to.getTime() - range.from.getTime() > maxRangeMs) {
    throw new AnalyticsInvalidRangeError("Analytics date range cannot exceed 366 days.");
  }
}
