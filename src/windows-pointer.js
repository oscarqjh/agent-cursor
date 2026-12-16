import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./windows-pointer.ps1', import.meta.url));

export class WindowsPointer {
  #worker;
  #exit;
  #request;
  #closed = false;
  #failure;

  constructor() {
    if (process.platform !== 'win32') {
      throw new Error('SystemCursor requires a pointer adapter on this platform');
    }
  }

  #start() {
    const executable = join(process.env.SystemRoot ?? 'C:/Windows',
      'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const command = '& ([scriptblock]::Create([IO.File]::ReadAllText($env:AGENT_CURSOR_WORKER_SCRIPT)))';
    const worker = spawn(executable, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', command], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, AGENT_CURSOR_WORKER_SCRIPT: script },
    });
    this.#worker = worker;
    let diagnostics = '';
    worker.stderr.setEncoding('utf8').on('data', (chunk) => {
      diagnostics = (diagnostics + chunk).slice(-4096);
    });
    const replies = createInterface({ input: worker.stdout });
    replies.on('line', (line) => {
      const request = this.#request;
      if (!request) return;
      this.#request = undefined;
      try {
        const reply = JSON.parse(line);
        if (reply.error) throw new Error(reply.error);
        request.resolve(reply.value);
      } catch (error) {
        request.reject(error);
      }
    });
    const fail = (error) => {
      this.#failure ??= error;
      this.#request?.reject(this.#failure);
      this.#request = undefined;
    };
    worker.on('error', fail);
    worker.stdin.on('error', fail);
    this.#exit = new Promise((resolve) => {
      worker.once('close', (code) => {
        fail(new Error(diagnostics.trim() || `Windows cursor process exited (code ${code})`));
        replies.close();
        resolve();
      });
    });
  }

  #send(action, args = []) {
    if (this.#closed) throw new Error('SystemCursor is closed');
    if (this.#failure) throw this.#failure;
    if (!this.#worker) this.#start();
    return new Promise((resolve, reject) => {
      this.#request = { resolve, reject };
      this.#worker.stdin.write(`${JSON.stringify({ action, args })}\n`);
    });
  }

  position() {
    return this.#send('position');
  }

  size() {
    return this.#send('size');
  }

  atPrimaryCorner() {
    return this.#send('atPrimaryCorner');
  }

  move(x, y) {
    return this.#send('move', [Math.round(x), Math.round(y)]);
  }

  down(button) {
    return this.#send('down', [button]);
  }

  up(button) {
    return this.#send('up', [button]);
  }

  scroll(x, y) {
    return this.#send('scroll', [Math.round(x), -Math.round(y)]);
  }

  async close() {
    this.#closed = true;
    this.#worker?.stdin.end();
    await this.#exit;
  }
}
