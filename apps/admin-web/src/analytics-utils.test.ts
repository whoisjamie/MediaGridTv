import { describe, expect, it } from "vitest";
import {
  buildAnalyticsPath,
  buildAnalyticsExportPath,
  formatMilliseconds,
  formatPercentage,
  formatWatchTime,
  getLargestAnalyticsCount,
} from "./analytics-utils";

describe("analytics utilities", () => {
  it("builds date-bounded analytics paths from presets", () => {
    expect(
      buildAnalyticsPath(
        {
          preset: "24H",
          limit: 5,
          deviceId: "",
          videoId: "",
        },
        new Date("2026-07-03T12:00:00.000Z"),
      ),
    ).toBe(
      "/api/v1/admin/analytics?from=2026-07-02T12%3A00%3A00.000Z&to=2026-07-03T12%3A00%3A00.000Z&limit=5",
    );
    expect(
      buildAnalyticsExportPath(
        {
          preset: "7D",
          limit: 20,
          deviceId: "",
          videoId: "",
        },
        new Date("2026-07-03T12:00:00.000Z"),
      ),
    ).toBe(
      "/api/v1/admin/analytics/export?from=2026-06-26T12%3A00%3A00.000Z&to=2026-07-03T12%3A00%3A00.000Z&limit=20",
    );
  });

  it("builds analytics paths with device and video filters", () => {
    expect(
      buildAnalyticsPath(
        {
          preset: "7D",
          limit: 10,
          deviceId: "",
          videoId: "bbbb0000-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        },
        new Date("2026-07-04T06:00:00.000Z"),
      ),
    ).toBe(
      "/api/v1/admin/analytics?from=2026-06-27T06%3A00%3A00.000Z&to=2026-07-04T06%3A00%3A00.000Z&limit=10&videoId=bbbb0000-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    );
  });

  it("formats analytics metrics for compact dashboard cards", () => {
    expect(formatPercentage(76.666)).toBe("76.7%");
    expect(formatMilliseconds(null)).toBe("No data");
    expect(formatMilliseconds(450)).toBe("450 ms");
    expect(formatMilliseconds(1_250)).toBe("1.3 s");
    expect(formatWatchTime(125_000)).toBe("2m 05s");
  });

  it("finds the largest count for bar scaling", () => {
    expect(getLargestAnalyticsCount([{ count: 2 }, { count: 9 }], (item) => item.count)).toBe(9);
    expect(getLargestAnalyticsCount([], () => 1)).toBe(0);
  });
});
