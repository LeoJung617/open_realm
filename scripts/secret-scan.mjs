// Minimal secret scan: fails if likely credentials are committed in tracked source files.
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
const files = execSync('git ls-files --cached --others --exclude-standard', { encoding: 'utf8' })
  .split('\n').filter((f) => f && !f.startsWith('node_modules/') && !/\.(png|jpg|jpeg|gif|ico|woff2?|ttf|ogg|mp3|wav|glb)$/i.test(f));
const patterns = [
  /AKIA[0-9A-Z]{16}/, /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/, /sk-[A-Za-z0-9]{32,}/,
  /ghp_[A-Za-z0-9]{36}/, /xox[baprs]-[A-Za-z0-9-]{10,}/, /AIza[0-9A-Za-z_-]{35}/,
];
let bad = 0;
for (const f of files) {
  let t; try { t = readFileSync(f, 'utf8'); } catch { continue; }
  for (const p of patterns) if (p.test(t)) { console.error(`secret-like pattern in ${f}: ${p}`); bad++; }
}
if (bad) { process.exit(1); } else console.log(`secret-scan: ${files.length} files clean`);
