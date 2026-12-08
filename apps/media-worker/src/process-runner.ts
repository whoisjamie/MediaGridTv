import { spawn } from "node:child_process";

export type ProcessRunOptions = {
  timeoutMs: number;
};

export type ProcessRunResult = {
  stdout: string;
  stderr: string;
};

export interface MediaProcessRunner {
  run(command: string, args: string[], options: ProcessRunOptions): Promise<ProcessRunResult>;
}

export class ChildProcessMediaRunner implements MediaProcessRunner {
  async run(
    command: string,
    args: string[],
    options: ProcessRunOptions,
  ): Promise<ProcessRunResult> {
    return new Promise((resolve, reject) => {
      const child = spawn(command, args, {
        stdio: ["ignore", "pipe", "pipe"],
      });
      let stdout = "";
      let stderr = "";
      let settled = false;
      const timeout = setTimeout(() => {
        if (settled) {
          return;
        }

        settled = true;
        child.kill("SIGKILL");
        reject(new Error(`${command} timed out after ${options.timeoutMs}ms.`));
      }, options.timeoutMs);

      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => {
        stdout += chunk;
      });
      child.stderr.on("data", (chunk: string) => {
        stderr += chunk;
        for (const line of chunk.split("\n").filter(Boolean)) {
          console.info({ process: command, stderr: line });
        }
      });
      child.on("error", (error) => {
        if (settled) {
          return;
        }

        settled = true;
        clearTimeout(timeout);
        reject(error);
      });
      child.on("close", (exitCode) => {
        if (settled) {
          return;
        }

        settled = true;
        clearTimeout(timeout);

        if (exitCode === 0) {
          resolve({ stdout, stderr });
          return;
        }

        reject(new Error(`${command} exited with code ${exitCode}: ${stderr}`));
      });
    });
  }
}
