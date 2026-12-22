import type { Target } from "@devera/shared";

export interface ExecOptions {
  timeoutSec?: number;
  onOutput?: (chunk: string, stream: "stdout" | "stderr") => void;
}

export interface ExecResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

/**
 * Execution transport towards a target.
 *
 * Phase 1 ships two implementations: `LocalTransport` (commands on this machine)
 * and `SshTransport` (direct SSH). A future optional HTTP transport towards a small
 * agent daemon installed on the target can implement the same interface without
 * touching the planner or the executor.
 */
export interface Transport {
  readonly kind: string;
  exec(command: string, options?: ExecOptions): Promise<ExecResult>;
  writeFile(dest: string, content: string, mode?: string): Promise<void>;
  close(): Promise<void>;
}

export { LocalTransport } from "./local.js";
export { SshTransport } from "./ssh.js";

import { LocalTransport } from "./local.js";
import { SshTransport } from "./ssh.js";

export function createTransport(target: Target): Transport {
  return target.mode === "local" ? new LocalTransport() : new SshTransport(target);
}
