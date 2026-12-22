import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import type { Target } from "@devera/shared";
import type { ConnectConfig, SFTPWrapper } from "ssh2";
import { Client } from "ssh2";
import { LabError } from "./errors.js";
import type { ExecOptions, ExecResult, Transport } from "./transport.js";

export function expandHome(value: string): string {
  if (value === "~") return homedir();
  if (value.startsWith("~/")) return path.join(homedir(), value.slice(2));
  return value;
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/** Direct SSH transport (no agent required on the target). */
export class SshTransport implements Transport {
  readonly kind = "ssh";
  private client: Client | null = null;

  constructor(private readonly target: Target) {}

  private async connect(): Promise<Client> {
    if (this.client) return this.client;
    if (this.target.mode !== "ssh" || !this.target.host || !this.target.user) {
      throw new LabError("SSH_CONFIG", `Target "${this.target.id}" is not an SSH target`);
    }
    const config: ConnectConfig = {
      host: this.target.host,
      port: this.target.port ?? 22,
      username: this.target.user,
      readyTimeout: 15000,
      keepaliveInterval: 10000,
    };
    if (this.target.key) {
      const keyPath = expandHome(this.target.key);
      try {
        config.privateKey = await readFile(keyPath);
      } catch (error) {
        throw new LabError("SSH_KEY", `Cannot read SSH key ${keyPath}: ${(error as Error).message}`);
      }
    }
    const client = new Client();
    await new Promise<void>((resolve, reject) => {
      client.once("ready", () => resolve());
      client.once("error", (error: Error) => {
        reject(
          new LabError(
            "SSH_CONNECT",
            `SSH connection to ${this.target.user}@${this.target.host}:${this.target.port} failed: ${error.message}`,
          ),
        );
      });
      client.connect(config);
    });
    this.client = client;
    return client;
  }

  async exec(command: string, options: ExecOptions = {}): Promise<ExecResult> {
    const client = await this.connect();
    return await new Promise<ExecResult>((resolve, reject) => {
      client.exec(command, (error, stream) => {
        if (error) {
          reject(new LabError("SSH_EXEC", `Cannot execute command: ${error.message}`));
          return;
        }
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
            stream.destroy();
            finish(() =>
              reject(new LabError("TIMEOUT", `Command timed out after ${options.timeoutSec}s: ${command}`)),
            );
          }, options.timeoutSec * 1000);
        }
        stream.on("data", (data: Buffer) => {
          const text = data.toString();
          stdout += text;
          options.onOutput?.(text, "stdout");
        });
        stream.stderr.on("data", (data: Buffer) => {
          const text = data.toString();
          stderr += text;
          options.onOutput?.(text, "stderr");
        });
        stream.on("close", (code: number | null) => {
          finish(() => resolve({ exitCode: code ?? 1, stdout, stderr }));
        });
        stream.on("error", (err: Error) => {
          finish(() => reject(new LabError("SSH_EXEC", `SSH stream error: ${err.message}`)));
        });
      });
    });
  }

  async writeFile(dest: string, content: string, mode = "644"): Promise<void> {
    const client = await this.connect();
    const dir = path.posix.dirname(dest);
    await this.exec(`mkdir -p ${shellQuote(dir)}`);
    await new Promise<void>((resolve, reject) => {
      client.sftp((error: Error | undefined, sftp: SFTPWrapper) => {
        if (error) {
          reject(new LabError("SSH_SFTP", `Cannot open SFTP session: ${error.message}`));
          return;
        }
        sftp.writeFile(dest, Buffer.from(content, "utf8"), (writeError: Error | null | undefined) => {
          if (writeError) {
            sftp.end();
            reject(new LabError("SSH_SFTP", `Cannot write ${dest}: ${writeError.message}`));
            return;
          }
          sftp.chmod(dest, Number.parseInt(mode, 8), (chmodError: Error | null | undefined) => {
            sftp.end();
            if (chmodError) {
              reject(new LabError("SSH_SFTP", `Cannot chmod ${dest}: ${chmodError.message}`));
            } else {
              resolve();
            }
          });
        });
      });
    });
  }

  async close(): Promise<void> {
    this.client?.end();
    this.client = null;
  }
}
