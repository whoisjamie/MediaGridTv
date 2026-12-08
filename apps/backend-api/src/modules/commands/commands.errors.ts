import { AppError } from "@mediagrid/backend-core";

export const commandErrorCodes = {
  deviceNotFound: "COMMAND_DEVICE_NOT_FOUND",
  commandNotFound: "COMMAND_NOT_FOUND",
  commandExpired: "COMMAND_EXPIRED",
  commandAlreadyCompleted: "COMMAND_ALREADY_COMPLETED",
  invalidCommandTarget: "COMMAND_INVALID_TARGET",
} as const;

export class CommandDeviceNotFoundError extends AppError {
  constructor() {
    super(commandErrorCodes.deviceNotFound, "Target device was not found.", 404);
  }
}

export class CommandNotFoundError extends AppError {
  constructor() {
    super(commandErrorCodes.commandNotFound, "Command was not found for this device.", 404);
  }
}

export class CommandExpiredError extends AppError {
  constructor() {
    super(commandErrorCodes.commandExpired, "Command is expired.", 409);
  }
}

export class CommandAlreadyCompletedError extends AppError {
  constructor() {
    super(commandErrorCodes.commandAlreadyCompleted, "Command already has a terminal state.", 409);
  }
}

export class InvalidCommandTargetError extends AppError {
  constructor() {
    super(commandErrorCodes.invalidCommandTarget, "Command does not target this device.", 403);
  }
}
