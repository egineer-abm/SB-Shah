const { publicConfig } = require('./runtime-config-values');

module.exports = function handler(req, res) {
  if (!['GET', 'HEAD'].includes(req.method)) {
    res.setHeader('Allow', 'GET, HEAD');
    res.status(405).end('Method not allowed');
    return;
  }

  const config = publicConfig(process.env);

  res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).end(
    req.method === 'HEAD'
      ? ''
      : `window.SUPABASE_URL=${JSON.stringify(config.url)};window.SUPABASE_PUBLISHABLE_KEY=${JSON.stringify(config.key)};`
  );
};
