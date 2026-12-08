import { AppError } from "@mediagrid/backend-core";

export const authErrorCodes = {
  invalidCredentials: "AUTH_INVALID_CREDENTIALS",
  invalidRefreshToken: "AUTH_INVALID_REFRESH_TOKEN",
  missingAccessToken: "AUTH_MISSING_ACCESS_TOKEN",
  invalidAccessToken: "AUTH_INVALID_ACCESS_TOKEN",
  inactiveAdmin: "AUTH_INACTIVE_ADMIN",
  insufficientPermission: "AUTH_INSUFFICIENT_PERMISSION",
  invalidAdminUserInput: "AUTH_INVALID_ADMIN_USER_INPUT",
  adminUserNotFound: "AUTH_ADMIN_USER_NOT_FOUND",
  adminUserConflict: "AUTH_ADMIN_USER_CONFLICT",
  selfManagementDenied: "AUTH_SELF_MANAGEMENT_DENIED",
} as const;

export class InvalidCredentialsError extends AppError {
  constructor() {
    super(authErrorCodes.invalidCredentials, "Invalid username/email or password.", 401);
  }
}

export class InvalidRefreshTokenError extends AppError {
  constructor() {
    super(authErrorCodes.invalidRefreshToken, "Invalid or expired refresh token.", 401);
  }
}

export class MissingAccessTokenError extends AppError {
  constructor() {
    super(authErrorCodes.missingAccessToken, "Missing bearer access token.", 401);
  }
}

export class InvalidAccessTokenError extends AppError {
  constructor() {
    super(authErrorCodes.invalidAccessToken, "Invalid or expired access token.", 401);
  }
}

export class InactiveAdminError extends AppError {
  constructor() {
    super(authErrorCodes.inactiveAdmin, "Administrator account is inactive.", 403);
  }
}

export class InsufficientAdminPermissionError extends AppError {
  constructor(permission: string) {
    super(
      authErrorCodes.insufficientPermission,
      "Administrator does not have permission to perform this action.",
      403,
      { permission },
    );
  }
}

export class InvalidAdminUserInputError extends AppError {
  constructor() {
    super(authErrorCodes.invalidAdminUserInput, "Administrator account input is invalid.", 400);
  }
}

export class AdminUserNotFoundError extends AppError {
  constructor() {
    super(authErrorCodes.adminUserNotFound, "Administrator account was not found.", 404);
  }
}

export class AdminUserConflictError extends AppError {
  constructor() {
    super(
      authErrorCodes.adminUserConflict,
      "Administrator email or username is already in use.",
      409,
    );
  }
}

export class AdminSelfManagementDeniedError extends AppError {
  constructor() {
    super(
      authErrorCodes.selfManagementDenied,
      "Administrators cannot change their own role or active state.",
      409,
    );
  }
}
