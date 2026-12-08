import {
  CommandDeviceNotFoundError,
  CommandNotFoundError,
  InvalidCommandTargetError,
} from "./commands.errors";
import { assertCommandIsActionable, isTerminalCommandStatus } from "./commands.policy";
import type { CommandDispatchQueue } from "./commands.queue";
import { getTargetForDevice, type CommandsRepository } from "./commands.repository";
import type { CommandResultStatus, DeviceCommand, PublicDeviceCommand } from "./commands.types";

export class CommandsService {
  constructor(
    private readonly commandsRepository: CommandsRepository,
    private readonly dispatchQueue?: CommandDispatchQueue,
  ) {}

  async createForDevice(input: {
    deviceId: string;
    commandType: string;
    payload: unknown;
    idempotencyKey: string;
    priority?: number;
    expiresAt: Date;
    createdBy?: string | null;
  }): Promise<PublicDeviceCommand> {
    const existingCommand = await this.commandsRepository.findByIdempotencyKey(
      input.idempotencyKey,
    );

    if (existingCommand) {
      return toPublicCommand(await this.enqueueForDispatch(existingCommand));
    }

    if (!(await this.commandsRepository.deviceExists(input.deviceId))) {
      throw new CommandDeviceNotFoundError();
    }

    const command = await this.commandsRepository.createForDevice({
      deviceId: input.deviceId,
      commandType: input.commandType,
      payload: input.payload,
      idempotencyKey: input.idempotencyKey,
      priority: input.priority ?? 0,
      expiresAt: input.expiresAt,
      createdBy: input.createdBy,
    });

    return toPublicCommand(await this.enqueueForDispatch(command));
  }

  async getPendingForDevice(deviceId: string): Promise<PublicDeviceCommand[]> {
    const now = new Date();
    await this.commandsRepository.expireStaleForDevice(deviceId, now);
    const commands = await this.commandsRepository.findPendingForDevice(deviceId, now);

    return commands.map(toPublicCommand);
  }

  async acknowledge(commandId: string, deviceId: string): Promise<PublicDeviceCommand> {
    const now = new Date();
    const command = await this.getActionableCommandForDevice(commandId, deviceId, now);
    const target = getTargetForDevice(command, deviceId);

    if (!target) {
      throw new InvalidCommandTargetError();
    }

    if (isTerminalCommandStatus(target.status)) {
      return toPublicCommand(command);
    }

    return toPublicCommand(await this.commandsRepository.markReceived(commandId, deviceId, now));
  }

  async storeResult(input: {
    commandId: string;
    deviceId: string;
    status: CommandResultStatus;
    result?: unknown;
    error?: unknown;
  }): Promise<PublicDeviceCommand> {
    const now = new Date();
    const command = await this.getActionableCommandForDevice(input.commandId, input.deviceId, now);
    const target = getTargetForDevice(command, input.deviceId);

    if (!target) {
      throw new InvalidCommandTargetError();
    }

    if (isTerminalCommandStatus(target.status)) {
      return toPublicCommand(command);
    }

    return toPublicCommand(
      await this.commandsRepository.storeResult({
        ...input,
        completedAt: now,
      }),
    );
  }

  private async getActionableCommandForDevice(
    commandId: string,
    deviceId: string,
    now: Date,
  ): Promise<DeviceCommand> {
    const command = await this.commandsRepository.findByIdForDevice(commandId, deviceId);

    if (!command) {
      throw new CommandNotFoundError();
    }

    assertCommandIsActionable(command, now);

    return command;
  }

  private async enqueueForDispatch(command: DeviceCommand): Promise<DeviceCommand> {
    if (!this.dispatchQueue || isTerminalCommandStatus(command.status)) {
      return command;
    }

    const now = new Date();

    if (command.expiresAt.getTime() <= now.getTime()) {
      return command;
    }

    const target = command.targets[0];

    if (!target || target.status !== "PENDING") {
      return command;
    }

    await this.dispatchQueue.enqueue({
      commandId: command.id,
      deviceId: target.deviceId,
      priority: command.priority,
      expiresAt: command.expiresAt.toISOString(),
      enqueuedAt: now.toISOString(),
    });

    return this.commandsRepository.markQueued(command.id, target.deviceId);
  }
}

export function toPublicCommand(command: DeviceCommand): PublicDeviceCommand {
  return {
    id: command.id,
    commandType: command.commandType,
    payload: command.payload,
    idempotencyKey: command.idempotencyKey,
    priority: command.priority,
    expiresAt: command.expiresAt.toISOString(),
    status: command.status,
    createdAt: command.createdAt.toISOString(),
  };
}
