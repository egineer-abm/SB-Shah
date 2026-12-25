const http = require('http');
const fs = require('fs');
const path = require('path');
const root = __dirname;
const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 4173);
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
const clientKey = env.SUPABASE_ANON_KEY || env.SUPABASE_PUBLISHABLE_KEY || env.Supabase_Publishable_Key || env.Supabase_Publishable_key || '';
function isPrivilegedKey(value) {
  if (!value || /^sb_secret_/i.test(value) || /service_role/i.test(value)) return true;
  const payload = value.split('.')[1];
  if (!payload) return false;
  try { return ['service_role', 'supabase_admin'].includes(JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')).role); }
  catch { return false; }
}
const config = {
  url: env.SUPABASE_URL || env.Supabase_URL || env.Supabase_Url || '',
  key: isPrivilegedKey(clientKey) ? '' : clientKey
};
const types = { '.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.svg':'image/svg+xml','.xlsx':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
const publicFiles = new Set([
  '/', '/index.html', '/app.js', '/styles.css', '/tokens.css', '/base.css',
  '/js/calc.js', '/js/monthly.js', '/js/proofs.js', '/js/export-monthly.js',
  '/assets/logo.png', '/assets/expense-export-template.xlsx'
]);
function setSecurityHeaders(res) {
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' https://cdn.jsdelivr.net; connect-src 'self' https://*.supabase.co wss://*.supabase.co; img-src 'self' data: https://*.supabase.co; style-src 'self'; font-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
}
http.createServer((req,res) => {
  setSecurityHeaders(res);
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); }
  catch { res.writeHead(400); return res.end('Bad request'); }
  if (!['GET','HEAD'].includes(req.method)) { res.writeHead(405, {Allow:'GET, HEAD'}); return res.end('Method not allowed'); }
  if (pathname === '/runtime-config.js') {
    res.writeHead(200, {'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store'});
    return res.end(req.method === 'HEAD' ? '' : `window.SUPABASE_URL=${JSON.stringify(config.url)};window.SUPABASE_ANON_KEY=${JSON.stringify(config.key)};`);
  }
  if (pathname.split('/').some(part => part.startsWith('.'))) { res.writeHead(404); return res.end('Not found'); }
  if (!publicFiles.has(pathname)) { res.writeHead(404); return res.end('Not found'); }
  const target = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
  if (!target.startsWith(root + path.sep)) { res.writeHead(403); return res.end('Forbidden'); }
  fs.readFile(target, (err,data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, {'Content-Type': types[path.extname(target)] || 'application/octet-stream'}); res.end(req.method === 'HEAD' ? undefined : data);
  });
}).listen(port, host, () => console.log(`App: http://${host}:${port}`));
