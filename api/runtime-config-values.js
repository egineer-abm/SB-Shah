const fs = require('fs');
const path = require('path');

function parseEnvironmentFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const values = {};
  const content = fs.readFileSync(filePath, 'utf8');
  for (const line of content.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][\w]*)\s*=\s*(.*?)\s*$/);
    if (match && !match[1].startsWith('#')) {
      values[match[1]] = match[2].replace(/^['"]|['"]$/g, '');
    }
  }
  return values;
}

function readEnvironment(root, processEnvironment = process.env) {
  return {
    ...parseEnvironmentFile(path.join(root, '.env')),
    ...parseEnvironmentFile(path.join(root, '.env.local')),
    ...processEnvironment
  };
}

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

function publicConfig(environment) {
  const env = environment || {};
  const candidateKey =
    env.SUPABASE_ANON_KEY || env.SUPABASE_PUBLISHABLE_KEY || env.Supabase_Publishable_Key ||
    env.Supabase_Publishable_key || '';
  return {
    url: env.SUPABASE_URL || env.Supabase_URL || env.Supabase_Url || '',
    key: isPrivilegedKey(candidateKey) ? '' : candidateKey
  };
}

module.exports = { parseEnvironmentFile, readEnvironment, isPrivilegedKey, publicConfig };
