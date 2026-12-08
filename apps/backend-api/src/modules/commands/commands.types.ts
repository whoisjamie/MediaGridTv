export type CommandStatus =
  | "PENDING"
  | "QUEUED"
  | "DISPATCHED"
  | "RECEIVED"
  | "EXECUTING"
  | "SUCCEEDED"
  | "FAILED"
  | "EXPIRED"
  | "CANCELLED";

export type DeviceCommand = {
  id: string;
  commandType: string;
  payload: unknown;
  idempotencyKey: string;
  priority: number;
  expiresAt: Date;
  status: CommandStatus;
  createdBy: string | null;
  createdAt: Date;
  targets: CommandTarget[];
};

export type CommandTarget = {
  id: string;
  commandId: string;
  deviceId: string;
  status: CommandStatus;
  dispatchedAt: Date | null;
  receivedAt: Date | null;
  completedAt: Date | null;
  result: unknown;
  error: unknown;
};

export type PublicDeviceCommand = {
  id: string;
  commandType: string;
  payload: unknown;
  idempotencyKey: string;
  priority: number;
  expiresAt: string;
  status: CommandStatus;
  createdAt: string;
};

export type CommandResultStatus = "SUCCEEDED" | "FAILED";

export type CreateCommandInput = {
  deviceId: string;
  commandType: string;
  payload: unknown;
  idempotencyKey: string;
  priority: number;
  expiresAt: Date;
  createdBy?: string | null;
};
