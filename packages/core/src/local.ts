import { spawn } from "node:child_process";
import { chmod, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { LabError } from "./errors.js";
import type { ExecOptions, ExecResult, Transport } from "./transport.js";

/** Runs commands on the local machine through `/bin/sh -c` (tests, local targets). */
export class LocalTransport implements Transport {
  readonly kind = "local";

  async exec(command: string, options: ExecOptions = {}): Promise<ExecResult> {
    return await new Promise<ExecResult>((resolve, reject) => {
      const child = spawn("/bin/sh", ["-c", command], { stdio: ["ignore", "pipe", "pipe"] });
      let stdout = "";
      let stderr = "";
      let settled = false;
      let timer: NodeJS.Timeout | undefined;

      const finish = (callback: () => void) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        callback();
      };

      if (options.timeoutSec) {
        timer = setTimeout(() => {
          child.kill("SIGKILL");
          finish(() =>
            reject(new LabError("TIMEOUT", `Command timed out after ${options.timeoutSec}s: ${command}`)),
          );
        }, options.timeoutSec * 1000);
      }
      child.stdout.on("data", (data: Buffer) => {
        const text = data.toString();
        stdout += text;
        options.onOutput?.(text, "stdout");
      });
      child.stderr.on("data", (data: Buffer) => {
        const text = data.toString();
        stderr += text;
        options.onOutput?.(text, "stderr");
      });
      child.on("error", (error) => {
        finish(() => reject(new LabError("EXEC", `Failed to run command: ${error.message}`)));
      });
      child.on("close", (code) => {
        finish(() => resolve({ exitCode: code ?? 1, stdout, stderr }));
      });
    });
  }

  async writeFile(dest: string, content: string, mode = "644"): Promise<void> {
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, content, { encoding: "utf8" });
    await chmod(dest, Number.parseInt(mode, 8));
  }

  async close(): Promise<void> {
    // nothing to close
  }
}
