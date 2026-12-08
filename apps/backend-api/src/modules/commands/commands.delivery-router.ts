import { randomUUID } from "node:crypto";
import type Redis from "ioredis";
import type { PublicDeviceCommand } from "./commands.types";
import { DeviceCommandSocketRegistry } from "./commands.websockets";

export type CommandDeliveryRouteInput = {
  commandId: string;
  deviceId: string;
  command: PublicDeviceCommand;
};

export interface CommandDeliveryRouter {
  deliver(input: CommandDeliveryRouteInput): Promise<boolean>;
  close?(): Promise<void>;
}

type RedisCommandDeliveryRequest = CommandDeliveryRouteInput & {
  requestId: string;
  sourceInstanceId: string;
};

type RedisCommandDeliveryAck = {
  requestId: string;
  sourceInstanceId: string;
  deliveredByInstanceId: string;
};

const commandDeliveryRequestChannel = "mediagrid:device-command-delivery";
const commandDeliveryAckChannelPrefix = "mediagrid:device-command-delivery-ack";

export class RedisCommandDeliveryRouter implements CommandDeliveryRouter {
  private readonly pendingAcks = new Map<string, (delivered: boolean) => void>();
  private readonly instanceId: string;
  private started = false;

  constructor(
    private readonly publisher: Redis,
    private readonly subscriber: Redis,
    private readonly socketRegistry: DeviceCommandSocketRegistry,
    options: {
      instanceId?: string;
      ackTimeoutMs?: number;
    } = {},
  ) {
    this.instanceId = options.instanceId ?? randomUUID();
    this.ackTimeoutMs = options.ackTimeoutMs ?? 500;
  }

  private readonly ackTimeoutMs: number;

  async start(): Promise<void> {
    if (this.started) {
      return;
    }

    // Unobserved ioredis "error" events are fatal; log and rely on its reconnects.
    this.publisher.on("error", (error) => {
      console.error({ error: error.message }, "Command delivery publisher error");
    });
    this.subscriber.on("error", (error) => {
      console.error({ error: error.message }, "Command delivery subscriber error");
    });
    this.subscriber.on("message", (_channel, message) => {
      void this.handleDeliveryRequest(message);
    });
    this.subscriber.on("pmessage", (_pattern, channel, message) => {
      this.handleDeliveryAck(channel, message);
    });
    await this.subscriber.subscribe(commandDeliveryRequestChannel);
    await this.subscriber.psubscribe(`${commandDeliveryAckChannelPrefix}:*`);
    this.started = true;
  }

  async deliver(input: CommandDeliveryRouteInput): Promise<boolean> {
    if (!this.started) {
      await this.start();
    }

    const requestId = randomUUID();
    const delivered = new Promise<boolean>((resolve) => {
      const timeout = setTimeout(() => {
        this.pendingAcks.delete(requestId);
        resolve(false);
      }, this.ackTimeoutMs);

      this.pendingAcks.set(requestId, (wasDelivered) => {
        clearTimeout(timeout);
        resolve(wasDelivered);
      });
    });

    await this.publisher.publish(
      commandDeliveryRequestChannel,
      JSON.stringify({
        ...input,
        requestId,
        sourceInstanceId: this.instanceId,
      } satisfies RedisCommandDeliveryRequest),
    );

    return delivered;
  }

  async close(): Promise<void> {
    for (const resolve of this.pendingAcks.values()) {
      resolve(false);
    }
    this.pendingAcks.clear();
    await Promise.allSettled([this.subscriber.quit(), this.publisher.quit()]);
  }

  private async handleDeliveryRequest(message: string): Promise<void> {
    const request = parseJson<RedisCommandDeliveryRequest>(message);

    if (!request || request.sourceInstanceId === this.instanceId) {
      return;
    }

    if (!this.socketRegistry.hasConnection(request.deviceId)) {
      return;
    }

    const delivered = this.socketRegistry.deliver(request.deviceId, request.command);

    if (!delivered) {
      return;
    }

    await this.publisher.publish(
      ackChannelFor(request.requestId),
      JSON.stringify({
        requestId: request.requestId,
        sourceInstanceId: request.sourceInstanceId,
        deliveredByInstanceId: this.instanceId,
      } satisfies RedisCommandDeliveryAck),
    );
  }

  private handleDeliveryAck(channel: string, message: string): void {
    const ack = parseJson<RedisCommandDeliveryAck>(message);

    if (!ack || ack.sourceInstanceId !== this.instanceId) {
      return;
    }

    if (channel !== ackChannelFor(ack.requestId)) {
      return;
    }

    const resolve = this.pendingAcks.get(ack.requestId);

    if (!resolve) {
      return;
    }

    this.pendingAcks.delete(ack.requestId);
    resolve(true);
  }
}

function ackChannelFor(requestId: string): string {
  return `${commandDeliveryAckChannelPrefix}:${requestId}`;
}

function parseJson<T>(message: string): T | null {
  try {
    return JSON.parse(message) as T;
  } catch {
    return null;
  }
}
