#!/usr/bin/env node
import { execFile } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);

export function renderRecordedScript(actions) {
  const calls = actions.map(({ type, from, to }) => {
    const point = JSON.stringify(from);
    switch (type) {
      case 'move': return `  await cursor.move_to(${point});`;
      case 'click': return `  await cursor.click_on(${point});`;
      case 'drag': return `  await cursor.drag_and_drop(${point}, ${JSON.stringify(to)});`;
      default: throw new TypeError(`Unknown recorded action: ${type}`);
    }
  });
  return [
    "import { SystemCursor } from 'agent-cursor';", '', 'const cursor = new SystemCursor();',
    'try {', ...calls, '} finally {', '  await cursor.close();', '}', '',
  ].join('\n');
}

export async function recordActions() {
  if (process.platform !== 'win32') throw new Error('The Agent Cursor recorder requires Windows');
  const powershell = join(process.env.SystemRoot ?? 'C:/Windows',
    'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const recorder = fileURLToPath(new URL('./agent-cursor-recorder.ps1', import.meta.url));
  const { stdout } = await run(powershell, [
    '-NoLogo', '-NoProfile', '-NonInteractive', '-STA', '-Command',
    '& ([scriptblock]::Create([IO.File]::ReadAllText($env:AGENT_CURSOR_RECORDER_SCRIPT)))',
  ], { env: { ...process.env, AGENT_CURSOR_RECORDER_SCRIPT: recorder } });
  return JSON.parse(stdout.trim() || 'null');
}

export async function launchRecorder() {
  const result = await recordActions();
  if (result) {
    const output = join(result.destination, `${result.file}.mjs`);
    await writeFile(output, renderRecordedScript(result.actions), 'utf8');
    return output;
  }
}

if (process.argv[1] && existsSync(process.argv[1]) &&
    realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const output = await launchRecorder();
    if (output) console.log(output);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
