import { AppError } from "@mediagrid/backend-core";

export const deviceErrorCodes = {
  invalidBootstrapSecret: "DEVICE_INVALID_BOOTSTRAP_SECRET",
  invalidRefreshToken: "DEVICE_INVALID_REFRESH_TOKEN",
  missingAccessToken: "DEVICE_MISSING_ACCESS_TOKEN",
  invalidAccessToken: "DEVICE_INVALID_ACCESS_TOKEN",
  revokedDevice: "DEVICE_REVOKED",
  disabledDevice: "DEVICE_DISABLED",
  notFound: "DEVICE_NOT_FOUND",
  alreadyRevoked: "DEVICE_ALREADY_REVOKED",
  enrollmentNotFound: "DEVICE_ENROLLMENT_NOT_FOUND",
  enrollmentAlreadyReviewed: "DEVICE_ENROLLMENT_ALREADY_REVIEWED",
} as const;

export class InvalidDeviceBootstrapSecretError extends AppError {
  constructor() {
    super(deviceErrorCodes.invalidBootstrapSecret, "Invalid device bootstrap credential.", 401);
  }
}

export class InvalidDeviceRefreshTokenError extends AppError {
  constructor() {
    super(deviceErrorCodes.invalidRefreshToken, "Invalid or expired device refresh token.", 401);
  }
}

export class MissingDeviceAccessTokenError extends AppError {
  constructor() {
    super(deviceErrorCodes.missingAccessToken, "Missing bearer device access token.", 401);
  }
}

export class InvalidDeviceAccessTokenError extends AppError {
  constructor() {
    super(deviceErrorCodes.invalidAccessToken, "Invalid or expired device access token.", 401);
  }
}

export class RevokedDeviceError extends AppError {
  constructor() {
    super(deviceErrorCodes.revokedDevice, "Device is revoked.", 403);
  }
}

export class DisabledDeviceError extends AppError {
  constructor() {
    super(deviceErrorCodes.disabledDevice, "Device is disabled.", 403);
  }
}

export class DeviceNotFoundError extends AppError {
  constructor() {
    super(deviceErrorCodes.notFound, "Device was not found.", 404);
  }
}

export class DeviceAlreadyRevokedError extends AppError {
  constructor() {
    super(deviceErrorCodes.alreadyRevoked, "Device is already revoked.", 409);
  }
}

export class DeviceEnrollmentNotFoundError extends AppError {
  constructor() {
    super(deviceErrorCodes.enrollmentNotFound, "Device enrollment request was not found.", 404);
  }
}

export class DeviceEnrollmentAlreadyReviewedError extends AppError {
  constructor() {
    super(
      deviceErrorCodes.enrollmentAlreadyReviewed,
      "Device enrollment request has already been reviewed.",
      409,
    );
  }
}
