function isPrivilegedKey(value) {
  if (!value || /^sb_secret_/i.test(value) || /service_role/i.test(value)) return true;
  const payload = value.split('.')[1];
  if (!payload) return false;
  try {
    return ['service_role', 'supabase_admin'].includes(
      JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')).role
    );
  } catch {
    return false;
  }
}

module.exports = function handler(req, res) {
  if (!['GET', 'HEAD'].includes(req.method)) {
    res.setHeader('Allow', 'GET, HEAD');
    res.status(405).end('Method not allowed');
    return;
  }

  const key =
    process.env.SUPABASE_ANON_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.Supabase_Publishable_Key ||
    process.env.Supabase_Publishable_key ||
    '';
  const config = {
    url: process.env.SUPABASE_URL || process.env.Supabase_URL || process.env.Supabase_Url || '',
    key: isPrivilegedKey(key) ? '' : key
  };

  res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).end(
    req.method === 'HEAD'
      ? ''
      : `window.SUPABASE_URL=${JSON.stringify(config.url)};window.SUPABASE_ANON_KEY=${JSON.stringify(config.key)};`
  );
};
