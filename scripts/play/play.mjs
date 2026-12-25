// Play the game from the command line, one command at a time. See scripts/play/README.md.
//   node scripts/play/play.mjs start [--fresh]        open the game (fresh = forget any saved game)
//   node scripts/play/play.mjs "hold W 2; key E"      play; prints the screenshot taken afterwards
//   node scripts/play/play.mjs --each "key I; key I"  one screenshot after every step
//   node scripts/play/play.mjs stop
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const PORT = Number(process.env.PLAY_PORT ?? 5199);
const url = `http://127.0.0.1:${PORT}/`;
const args = process.argv.slice(2);
const each = args.includes('--each'), fresh = args.includes('--fresh');
const cmd = args.filter((a) => !a.startsWith('--')).join(' ').trim();
if (!cmd) { console.log('usage: play.mjs start [--fresh] | "<command>; <command>" [--each] | stop'); process.exit(1); }

const post = async (body) => {
  const r = await fetch(url, { method: 'POST', body: JSON.stringify(body) });
  return r.json();
};
const alive = async () => { try { await fetch(url); return true; } catch { return false; } };

if (cmd === 'start' && !(await alive())) {
  const here = dirname(fileURLToPath(import.meta.url));
  spawn(process.execPath, [join(here, 'server.mjs')], { detached: true, stdio: 'ignore', env: process.env }).unref();
  for (let i = 0; i < 60 && !(await alive()); i++) await new Promise((r) => setTimeout(r, 250));
}
if (!(await alive())) { console.log(cmd === 'stop' ? 'no session' : 'no session: run "node scripts/play/play.mjs start" first'); process.exit(cmd === 'stop' ? 0 : 1); }
// start options: where the game is served, where the screenshots go, the screen size
const out = await post({ cmd, each, fresh, base: process.env.PLAY_BASE, out: process.env.PLAY_OUT, size: process.env.PLAY_SIZE });
if (out.error) { console.log('error:', out.error); process.exit(1); }
if (out.stopped) console.log('session closed');
for (const s of out.shots ?? []) console.log(s);
