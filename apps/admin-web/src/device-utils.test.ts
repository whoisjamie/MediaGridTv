import { describe, expect, it } from "vitest";
import {
  buildDeviceListPath,
  formatAppVersion,
  formatDeviceModel,
  formatPlatform,
  shortUuid,
  summarizeDevices,
} from "./device-utils";

describe("admin device utilities", () => {
  it("builds admin device list query paths from active filters", () => {
    expect(
      buildDeviceListPath({
        search: " lobby tv ",
        platform: "TIZEN",
        status: "DISABLED",
        page: 1,
      }),
    ).toBe(
      "/api/v1/admin/devices?page=1&limit=50&search=lobby+tv&platform=TIZEN&status=DISABLED",
    );
  });

  it("omits inactive filters from admin device list query paths", () => {
    expect(
      buildDeviceListPath({
        search: "   ",
        platform: "ALL",
        status: "ALL",
        page: 1,
      }),
    ).toBe("/api/v1/admin/devices?page=1&limit=50");
  });

  it("summarizes devices by status", () => {
    expect(
      summarizeDevices([
        { status: "ONLINE" },
        { status: "OFFLINE" },
        { status: "OFFLINE" },
        { status: "DISABLED" },
      ]),
    ).toEqual({
      ONLINE: 1,
      OFFLINE: 2,
      DISABLED: 1,
      REVOKED: 0,
    });
  });

  it("formats device display values", () => {
    expect(formatPlatform("ANDROID_TV")).toBe("Android TV");
    expect(formatDeviceModel({ manufacturer: "Samsung", model: "Q80" })).toBe("Samsung Q80");
    expect(formatDeviceModel({ manufacturer: null, model: null })).toBe("Unknown model");
    expect(formatAppVersion({ appVersion: "1.2.3", appVersionCode: 42 })).toBe("1.2.3 (42)");
    expect(formatAppVersion({ appVersion: null, appVersionCode: null })).toBe("Unknown");
    expect(shortUuid("22222222-2222-4222-8222-222222222222")).toBe("22222222");
  });
});
