import { AppError } from "@mediagrid/backend-core";

export const analyticsErrorCodes = {
  invalidRange: "ANALYTICS_INVALID_RANGE",
} as const;

export class AnalyticsInvalidRangeError extends AppError {
  constructor(message = "Analytics date range is invalid.") {
    super(analyticsErrorCodes.invalidRange, message, 422);
  }
}
