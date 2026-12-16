const http = require('http');
const fs = require('fs');
const path = require('path');
const root = __dirname;
function readEnv() {
  const values = {};
  for (const line of fs.readFileSync(path.join(root, '.env'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][\w]*)\s*=\s*(.*?)\s*$/);
    if (m && !m[1].startsWith('#')) values[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
  return values;
}
const env = readEnv();
// Only the project URL and public client key may be sent to the browser.
// Deliberately never read or expose SUPABASE_SECRET_KEY / service_role.
const config = {
  url: env.SUPABASE_URL || env.Supabase_URL || '',
  key: env.SUPABASE_ANON_KEY || env.SUPABASE_PUBLISHABLE_KEY || env.Supabase_Publishable_key || ''
};
const types = { '.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.svg':'image/svg+xml' };
http.createServer((req,res) => {
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); }
  catch { res.writeHead(400); return res.end('Bad request'); }
  if (!['GET','HEAD'].includes(req.method)) { res.writeHead(405, {Allow:'GET, HEAD'}); return res.end('Method not allowed'); }
  if (pathname === '/runtime-config.js') {
    res.writeHead(200, {'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store'});
    return res.end(req.method === 'HEAD' ? '' : `window.SUPABASE_URL=${JSON.stringify(config.url)};window.SUPABASE_ANON_KEY=${JSON.stringify(config.key)};`);
  }
  if (pathname.split('/').some(part => part.startsWith('.'))) { res.writeHead(404); return res.end('Not found'); }
  const target = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
  if (!target.startsWith(root + path.sep)) { res.writeHead(403); return res.end('Forbidden'); }
  fs.readFile(target, (err,data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, {'Content-Type': types[path.extname(target)] || 'application/octet-stream'}); res.end(req.method === 'HEAD' ? undefined : data);
  });
}).listen(Number(process.env.PORT || 4173), '127.0.0.1', () => console.log('App: http://127.0.0.1:4173'));
