import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { parseProof } from './verify.mjs';

// Only expose the public page and verifier. Never serve the whole checkout.
const files = new Map([
  ['index.html', 'text/html'], ['style.css', 'text/css'],
  ['app.mjs', 'text/javascript'], ['verify.mjs', 'text/javascript'],
  ['contract.mjs', 'text/javascript'], ['CONTRACT.md', 'text/plain'],
  ['TRANSACTION.md', 'text/plain'],
  ['proof.json', 'application/json'], ['README.md', 'text/plain']
]);

export const server = createServer(async (req, res) => {
  const path = req.url.split('?')[0];
  const file = path === '/' ? 'index.html' : path.slice(1);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method !== 'GET' || !files.has(file)) return res.writeHead(404).end();
  try {
    let body = await readFile(new URL(file, import.meta.url), 'utf8');
    if (file === 'proof.json') body = JSON.stringify(parseProof(body));
    res.writeHead(200, { 'Content-Type': files.get(file) + '; charset=utf-8' }).end(body);
  } catch (err) {
    res.writeHead(file === 'proof.json' && err.code === 'ENOENT' ? 204 : 500).end();
  }
});

server.listen(4173, '127.0.0.1', () => console.log('OrbitProof  http://127.0.0.1:4173/'));
process.on('SIGINT', () => server.close());
process.on('SIGTERM', () => server.close());
