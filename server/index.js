// Entry point: reads the configuration from the environment and starts the
// server (the API, plus the built front end when STATIC_ROOT is set).
// Uses only Node built-ins on purpose (see compose.yaml).
//
//   PORT           listening port (default 3000)
//   DOCS_ROOT      directory with the Markdown files (default /docs)
//   SETTINGS_ROOT  directory holding settings.json (default /config)
//   ALLOWED_HOSTS  comma-separated extra host names accepted besides localhost
//   STATIC_ROOT    built front end to serve (production image only)

import { createServer } from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createApp } from './app.js';

const port = Number(process.env.PORT ?? 3000);
const docsRoot = await fs.realpath(process.env.DOCS_ROOT ?? '/docs');
const settingsFile = path.join(process.env.SETTINGS_ROOT ?? '/config', 'settings.json');
const allowedHosts = (process.env.ALLOWED_HOSTS ?? '').split(',').filter(Boolean);
const staticRoot = process.env.STATIC_ROOT || undefined;

const server = createServer(createApp({ docsRoot, settingsFile, allowedHosts, staticRoot }));

server.listen(port, () => {
  console.log(
    `Listening on :${port}, docs: ${docsRoot}${staticRoot ? `, app: ${staticRoot}` : ''}`,
  );
});

// Exit promptly on `podman stop` / Ctrl+C instead of waiting for the kill timeout.
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
    server.closeAllConnections();
  });
}
