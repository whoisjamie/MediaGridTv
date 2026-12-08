import { describe, expect, it } from "vitest";
import { classifyBroadcastDelivery } from "./media.repository";

const deviceA = { id: "device-a", name: "Lobby TV", platform: "ANDROID_TV" };
const deviceB = { id: "device-b", name: "Break Room TV", platform: "ANDROID_TV" };
const deviceC = { id: "device-c", name: null, platform: "TIZEN" };

describe("classifyBroadcastDelivery", () => {
  it("marks a device PLAYED when it has a playback session for the broadcast", () => {
    const result = classifyBroadcastDelivery(
      [deviceA],
      [{ deviceId: deviceA.id }],
      [{ deviceId: deviceA.id, startedAt: new Date("2026-07-15T07:00:00Z") }],
    );

    expect(result).toEqual([
      {
        deviceId: deviceA.id,
        name: deviceA.name,
        platform: deviceA.platform,
        status: "PLAYED",
        playedAt: new Date("2026-07-15T07:00:00Z"),
      },
    ]);
  });

  it("marks a device PENDING when the command reached it but it hasn't reported a session yet", () => {
    const result = classifyBroadcastDelivery([deviceB], [{ deviceId: deviceB.id }], []);

    expect(result).toEqual([
      { deviceId: deviceB.id, name: deviceB.name, platform: deviceB.platform, status: "PENDING", playedAt: null },
    ]);
  });

  it("marks a device NOT_REACHED when it was never targeted (offline at broadcast time)", () => {
    const result = classifyBroadcastDelivery([deviceC], [], []);

    expect(result).toEqual([
      { deviceId: deviceC.id, name: deviceC.name, platform: deviceC.platform, status: "NOT_REACHED", playedAt: null },
    ]);
  });

  it("classifies every device in the fleet independently", () => {
    const result = classifyBroadcastDelivery(
      [deviceA, deviceB, deviceC],
      [{ deviceId: deviceA.id }, { deviceId: deviceB.id }],
      [{ deviceId: deviceA.id, startedAt: new Date("2026-07-15T07:00:00Z") }],
    );

    expect(result.map((device) => device.status)).toEqual(["PLAYED", "PENDING", "NOT_REACHED"]);
  });

  it("uses the earliest session when a device played the broadcast more than once, regardless of input order", () => {
    const result = classifyBroadcastDelivery(
      [deviceA],
      [{ deviceId: deviceA.id }],
      [
        { deviceId: deviceA.id, startedAt: new Date("2026-07-15T07:05:00Z") },
        { deviceId: deviceA.id, startedAt: new Date("2026-07-15T07:00:00Z") },
      ],
    );

    expect(result[0].playedAt).toEqual(new Date("2026-07-15T07:00:00Z"));
  });
});
