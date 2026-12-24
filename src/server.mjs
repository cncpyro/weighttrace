
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { makeReader, queryInputs } from './chain.mjs';
import { DEFAULT_SUBNET, unsigned } from '../public/diagnostics.mjs';

const files = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/app.mjs', ['app.mjs', 'text/javascript; charset=utf-8']],
  ['/diagnostics.mjs', ['diagnostics.mjs', 'text/javascript; charset=utf-8']],
  ['/demo.json', ['demo.json', 'application/json; charset=utf-8']],
  ['/permit-case.json', ['permit-case.json', 'application/json; charset=utf-8']],
]);
const reader = makeReader();
const cache = new Map();

function readSnapshot(input) {
  const key = JSON.stringify(input);
  const existing = cache.get(key);
  if (existing && existing.expiresAt > Date.now()) return existing.promise;

  if (cache.size >= 16) cache.delete(cache.keys().next().value);
  const entry = { expiresAt: Infinity };
  entry.promise = reader.snapshot(input).then(snapshot => {
    entry.expiresAt = Date.now() + 10_000;
    return snapshot;
  }, error => {
    if (cache.get(key) === entry) cache.delete(key);
    throw error;
  });
  cache.set(key, entry);
  return entry.promise;
}

function send(response, status, type, value) {
  response.writeHead(status, {
    'content-type': type,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  response.end(value);
}

function json(response, status, value) {
  send(response, status, 'application/json; charset=utf-8', JSON.stringify(value));
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://localhost');
  if (request.method !== 'GET') return json(response, 405, { error: 'Use GET.' });

  if (url.pathname === '/api/snapshot') {
    try {
      const input = queryInputs(
        url.searchParams.get('netuid') ?? DEFAULT_SUBNET,
        url.searchParams.get('uid') ?? undefined,
        url.searchParams.get('height') ?? undefined,
      );
      json(response, 200, await readSnapshot(input));
    } catch (error) {
      const status = error instanceof RangeError ? 400 : 502;
      json(response, status, { error: error.message });
    }
    return;
  }

  const file = files.get(url.pathname);
  if (!file) return json(response, 404, { error: 'Page not found.' });
  const [name, type] = file;
  try {
    send(response, 200, type, await readFile(new URL('../public/' + name, import.meta.url)));
  } catch {
    json(response, 404, { error: 'This file is unavailable.' });
  }
});

const port = unsigned(process.env.WEIGHTTRACE_PORT || 4187, 'Port', 1, 65535);
server.listen(port, '127.0.0.1', () => {
  console.log('WeightTrace is available at http://127.0.0.1:' + port);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(() => void reader.close()));
}
