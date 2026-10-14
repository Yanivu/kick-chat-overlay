import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './src/app.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT) || 3737;
const host = process.env.HOST || '127.0.0.1';
const lan = !['127.0.0.1', 'localhost', '::1'].includes(host);

const app = await createApp({ root, lan, dataDir: process.env.DATA_DIR || undefined });

function openBrowser(url) {
  const [cmd, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]]
    : process.platform === 'darwin' ? ['open', [url]]
      : ['xdg-open', [url]];
  try {
    spawn(cmd, args, { detached: true, stdio: 'ignore' }).unref();
  } catch { /* no browser available */ }
}

app.server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\nPort ${port} is already in use. Is the overlay already running in another window?`);
    console.error(`To use a different port: set PORT=4000 and start again.\n`);
  } else {
    console.error(err);
  }
  process.exit(1);
});

app.server.listen(port, host, () => {
  const base = `http://localhost:${port}`;
  console.log('');
  console.log('  Kick Chat Overlay is running');
  console.log('');
  console.log(`  Dashboard:       ${base}/dashboard`);
  console.log(`  OBS overlay URL: ${base}/overlay`);
  if (lan) console.log(`  (listening on ${host}:${port} for other computers on your network)`);
  console.log('');
  console.log('  Keep this window open while streaming. Press Ctrl+C to stop.');
  console.log('');
  if (process.argv.includes('--open')) openBrowser(`${base}/dashboard`);
});

let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  console.log('\nStopping…');
  const force = setTimeout(() => process.exit(0), 3000);
  force.unref();
  await app.close().catch(() => {});
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
