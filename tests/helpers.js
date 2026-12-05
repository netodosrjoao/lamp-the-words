import { createServer, request as httpRequest } from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.js';

/** Starts the API on a random port over fresh temporary docs/config folders. */
export async function startServer({ staticRoot } = {}) {
  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'lamp-test-')));
  const docs = path.join(base, 'docs');
  const config = path.join(base, 'config');
  const outside = path.join(base, 'outside');
  await Promise.all([docs, config, outside].map((dir) => fs.mkdir(dir)));

  const server = createServer(
    createApp({ docsRoot: docs, settingsFile: path.join(config, 'settings.json'), staticRoot }),
  );
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  /**
   * Sends a request; `headers` may override Host/Origin to simulate browsers.
   * @returns {Promise<{ status: number, headers: object, body: any, raw: Buffer }>}
   */
  function send(method, url, { body, headers = {} } = {}) {
    const payload =
      body === undefined || Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body));
    return new Promise((resolve, reject) => {
      const req = httpRequest(
        {
          host: '127.0.0.1',
          port,
          method,
          path: url,
          headers: { host: `localhost:${port}`, ...headers },
        },
        (res) => {
          const chunks = [];
          res.on('data', (chunk) => chunks.push(chunk));
          res.on('end', () => {
            const raw = Buffer.concat(chunks);
            let parsed;
            try {
              parsed = JSON.parse(raw.toString('utf8'));
            } catch {
              parsed = undefined;
            }
            resolve({ status: res.statusCode, headers: res.headers, body: parsed, raw });
          });
        },
      );
      req.on('error', reject);
      req.end(payload);
    });
  }

  return {
    docs,
    config,
    outside,
    port,
    send,
    async stop() {
      await new Promise((resolve) => server.close(resolve));
      await fs.rm(base, { recursive: true, force: true });
    },
  };
}

// 1x1 transparent PNG.
export const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
