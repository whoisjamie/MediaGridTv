import { assertCommandIsActionable, isTerminalCommandStatus } from "./commands.policy";
import { getTargetForDevice, type CommandsRepository } from "./commands.repository";
import { toPublicCommand } from "./commands.service";
import type { PublicDeviceCommand } from "./commands.types";
import type { CommandDispatchJob } from "./commands.queue";
import type { CommandDeliveryRouter } from "./commands.delivery-router";
import { DeviceCommandSocketRegistry } from "./commands.websockets";

export type CommandDispatchResult =
  | { status: "DISPATCHED"; command: PublicDeviceCommand }
  | { status: "OFFLINE"; command: PublicDeviceCommand }
  | { status: "SKIPPED"; reason: string };

export class CommandDispatcher {
  constructor(
    private readonly commandsRepository: CommandsRepository,
    private readonly socketRegistry: DeviceCommandSocketRegistry,
    private readonly deliveryRouter?: CommandDeliveryRouter,
  ) {}

  async dispatch(job: CommandDispatchJob): Promise<CommandDispatchResult> {
    const now = new Date();
    const command = await this.commandsRepository.findByIdForDevice(job.commandId, job.deviceId);

    if (!command) {
      return { status: "SKIPPED", reason: "command-not-found" };
    }

    try {
      assertCommandIsActionable(command, now);
    } catch {
      await this.commandsRepository.expireStaleForDevice(job.deviceId, now);

      return { status: "SKIPPED", reason: "command-not-actionable" };
    }

    const target = getTargetForDevice(command, job.deviceId);

    if (!target || isTerminalCommandStatus(target.status)) {
      return { status: "SKIPPED", reason: "target-not-dispatchable" };
    }

    if (target.status !== "PENDING" && target.status !== "QUEUED") {
      return { status: "SKIPPED", reason: "target-already-dispatched" };
    }

    const publicCommand = toPublicCommand(command);
    let delivered = this.socketRegistry.deliver(job.deviceId, publicCommand);

    if (!delivered && this.deliveryRouter) {
      delivered = await this.deliveryRouter.deliver({
        commandId: job.commandId,
        deviceId: job.deviceId,
        command: publicCommand,
      });
    }

    if (!delivered) {
      return { status: "OFFLINE", command: publicCommand };
    }

    return {
      status: "DISPATCHED",
      command: toPublicCommand(
        await this.commandsRepository.markDispatched(job.commandId, job.deviceId, now),
      ),
    };
  }
}
