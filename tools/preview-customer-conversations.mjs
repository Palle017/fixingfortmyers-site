// Loopback-only synthetic preview of the customer page. No private source, live endpoint, alert or real message.
//   node tools/preview-customer-conversations.mjs --port=18947
// Open the printed link in Chrome, Edge or Firefox. Safari refuses the preview's secure cookie on http://localhost.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {mockApi} from './customer-conversation-mock.mjs';

const argument = process.argv[2] || '--port=18947', port = Number(argument.slice(7));
if (process.argv.length > 3 || !/^--port=\d+$/.test(argument) || port < 1024 || port > 65535) throw Error('Use --port= with a number from 1024 through 65535.');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), origin = 'http://localhost:' + port;
const types = {'.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon'};
const files = new Map(['customer-conversation.css', 'customer-conversation.js', 'customer-conversation-protocol.js', 'assets/nav-pt-logo-176.webp', 'assets/fonts/barlow-400-latin.woff2', 'assets/fonts/barlow-600-latin.woff2', 'assets/fonts/barlow-800-latin.woff2', 'favicon.ico'].map(name => ['/' + name, name]));
for (const name of ['/customer-conversation', '/customer-conversation.html']) files.set(name, 'customer-conversation.html');

const api = mockApi(), sample = api.create();
api.add(sample, 'customer', 'Synthetic preview: the engine stalls at red lights.');
api.add(sample, 'shop', 'Synthetic preview: thanks. Does it happen with the A/C off too?');
const link = origin + '/customer-conversation#k=' + api.link(sample);

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, origin);
  response.setHeader('Cache-Control', 'no-store'); response.setHeader('Referrer-Policy', 'no-referrer'); response.setHeader('X-Robots-Tag', 'noindex, nofollow'); response.setHeader('X-Content-Type-Options', 'nosniff');
  const json = ({status, body, headers = {}, setCookie}) => {
    if (setCookie) response.setHeader('Set-Cookie', `${setCookie.name}=${setCookie.value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${setCookie.value ? 86400 : 0}`);
    response.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', ...headers}); response.end(JSON.stringify(body));
  };
  try {
    if (request.headers.host !== 'localhost:' + port || (request.headers.origin && request.headers.origin !== origin)) return json({status: 403, body: {ok: false, code: 'origin_refused'}});
    if (url.pathname === '/customer-conversation-config.js') { response.writeHead(200, {'Content-Type': types['.js']}); return response.end(`window.PT_CUSTOMER_CONVERSATION_CONFIG=${JSON.stringify({enabled: true, endpoint: origin})};`); }
    if (url.pathname.startsWith('/repair-conversations/')) {
      let text = ''; for await (const chunk of request) { text += chunk; if (text.length > 20_000) return json({status: 413, body: {ok: false, code: 'too_large'}}); }
      const cookies = Object.fromEntries((request.headers.cookie || '').split(';').map(part => part.trim().split('=')).filter(([name]) => name));
      const reply = api.handle({method: request.method, path: url.pathname + url.search, headers: request.headers, cookies, body: text ? JSON.parse(text) : undefined});
      if (reply.status === 201) setTimeout(() => api.add(sample, 'shop', 'Synthetic preview reply. No real message was sent.'), 4000).unref();
      return json(reply);
    }
    const file = request.method === 'GET' && files.get(url.pathname);
    if (!file) { response.writeHead(404); return response.end('Not part of this preview.'); }
    response.writeHead(200, {'Content-Type': types[path.extname(file)]}); response.end(fs.readFileSync(path.join(root, file)));
  } catch { if (!response.headersSent) json({status: 400, body: {ok: false, code: 'invalid_request'}}); else response.end(); }
});
server.listen(port, '127.0.0.1', () => console.log('Synthetic preview only. Open this private link:\n' + link));
