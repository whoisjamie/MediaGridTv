import { DisabledDeviceError, RevokedDeviceError } from "./devices.errors";
import type { RegisteredDevice } from "./devices.types";

export function assertDeviceCanAuthenticate(device: RegisteredDevice): void {
  if (device.status === "REVOKED" || device.revokedAt) {
    throw new RevokedDeviceError();
  }

  if (device.status === "DISABLED") {
    throw new DisabledDeviceError();
  }
}
