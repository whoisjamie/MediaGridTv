import { readdir, rm, stat } from "node:fs/promises";
import path from "node:path";

export type WorkspaceSweepResult = {
  scanned: number;
  removed: number;
};

/**
 * Removes leftover per-video workspace directories that a crashed worker
 * never cleaned up. Active workspaces are protected by the age threshold,
 * which must comfortably exceed the transcode timeout.
 */
export async function cleanStaleWorkspaces(input: {
  workRoot: string;
  maxAgeMs: number;
  now?: Date;
}): Promise<WorkspaceSweepResult> {
  const now = input.now ?? new Date();
  let entries;

  try {
    entries = await readdir(input.workRoot, { withFileTypes: true });
  } catch {
    // The work root does not exist until the first job runs.
    return { scanned: 0, removed: 0 };
  }

  const directories = entries.filter((entry) => entry.isDirectory());
  let removed = 0;

  for (const entry of directories) {
    const workspacePath = path.join(input.workRoot, entry.name);

    try {
      const stats = await stat(workspacePath);

      if (now.getTime() - stats.mtimeMs > input.maxAgeMs) {
        await rm(workspacePath, { force: true, recursive: true });
        removed += 1;
      }
    } catch {
      // The workspace was removed by its own worker between listing and
      // inspection; nothing left to clean.
    }
  }

  return { scanned: directories.length, removed };
}
