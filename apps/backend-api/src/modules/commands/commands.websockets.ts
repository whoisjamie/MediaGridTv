import type { PublicDeviceCommand } from "./commands.types";

export type CommandWebSocket = {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  on(event: "close", listener: () => void): void;
  on(event: "message", listener: (message: unknown) => void): void;
};

export type DeviceCommandWebSocketMessage =
  | {
      type: "DEVICE_COMMAND";
      version: 1;
      command: PublicDeviceCommand;
    }
  | {
      type: "AUTHENTICATED";
      version: 1;
      deviceId: string;
    }
  | {
      type: "PONG";
      version: 1;
      timestamp: string;
    };

export class DeviceCommandSocketRegistry {
  private readonly socketsByDeviceId = new Map<string, Set<CommandWebSocket>>();

  register(deviceId: string, socket: CommandWebSocket): void {
    const sockets = this.socketsByDeviceId.get(deviceId) ?? new Set<CommandWebSocket>();
    sockets.add(socket);
    this.socketsByDeviceId.set(deviceId, sockets);

    socket.on("close", () => {
      this.unregister(deviceId, socket);
    });
  }

  unregister(deviceId: string, socket: CommandWebSocket): void {
    const sockets = this.socketsByDeviceId.get(deviceId);

    if (!sockets) {
      return;
    }

    sockets.delete(socket);

    if (sockets.size === 0) {
      this.socketsByDeviceId.delete(deviceId);
    }
  }

  hasConnection(deviceId: string): boolean {
    const sockets = this.socketsByDeviceId.get(deviceId);

    if (!sockets) {
      return false;
    }

    return [...sockets].some((socket) => socket.readyState === 1);
  }

  closeAll(deviceId: string, code = 1008, reason = "Device deleted."): void {
    const sockets = this.socketsByDeviceId.get(deviceId);

    if (!sockets) {
      return;
    }

    // Copy before iterating: close fires the registered close listener,
    // which unregisters the socket and mutates the set.
    for (const socket of [...sockets]) {
      socket.close(code, reason);
    }
  }

  deliver(deviceId: string, command: PublicDeviceCommand): boolean {
    const sockets = this.socketsByDeviceId.get(deviceId);

    if (!sockets || sockets.size === 0) {
      return false;
    }

    const message = JSON.stringify({
      type: "DEVICE_COMMAND",
      version: 1,
      command,
    } satisfies DeviceCommandWebSocketMessage);
    let delivered = false;

    for (const socket of sockets) {
      if (socket.readyState !== 1) {
        continue;
      }

      socket.send(message);
      delivered = true;
    }

    return delivered;
  }
}

export function sendAuthenticated(socket: CommandWebSocket, deviceId: string): void {
  sendJson(socket, {
    type: "AUTHENTICATED",
    version: 1,
    deviceId,
  });
}

export function sendPong(socket: CommandWebSocket): void {
  sendJson(socket, {
    type: "PONG",
    version: 1,
    timestamp: new Date().toISOString(),
  });
}

function sendJson(socket: CommandWebSocket, message: DeviceCommandWebSocketMessage): void {
  if (socket.readyState === 1) {
    socket.send(JSON.stringify(message));
  }
}
