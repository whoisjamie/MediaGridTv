import { CommandAlreadyCompletedError, CommandExpiredError } from "./commands.errors";
import type { CommandStatus, DeviceCommand } from "./commands.types";

const terminalStatuses = new Set<CommandStatus>(["SUCCEEDED", "FAILED", "EXPIRED", "CANCELLED"]);

export function assertCommandIsActionable(command: DeviceCommand, now: Date): void {
  if (command.expiresAt.getTime() <= now.getTime()) {
    throw new CommandExpiredError();
  }

  if (terminalStatuses.has(command.status)) {
    throw new CommandAlreadyCompletedError();
  }
}

export function isTerminalCommandStatus(status: CommandStatus): boolean {
  return terminalStatuses.has(status);
}
