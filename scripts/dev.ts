// Development: compiles the browser code on every change (tsc --watch → dist/web) and runs the
// server with node --watch (restarts on changes; Node runs the .ts files directly).
//   npm run dev                 → server + client watch
//   npm run dev -- --inspect    → the same with the Node debugger on port 9229
// VS Code's launch configurations do the same with breakpoints (see .vscode/launch.json).
import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TSC = path.join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc');
const inspect = process.argv.includes('--inspect') ? ['--inspect=0.0.0.0:9229'] : [];

const children: ChildProcess[] = [
  spawn(process.execPath, [TSC, '-p', 'client', '--watch', '--preserveWatchOutput'], {
    cwd: ROOT,
    stdio: 'inherit',
  }),
  spawn(process.execPath, [...inspect, '--watch', 'server/index.ts'], {
    cwd: ROOT,
    stdio: 'inherit',
  }),
];

function stop() {
  for (const c of children) c.kill('SIGTERM');
  process.exit(0);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (const c of children)
  c.on('exit', (code) => {
    if (code) stop();
  });
