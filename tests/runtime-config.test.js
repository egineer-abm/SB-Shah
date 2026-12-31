const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Config = require('../api/runtime-config-values.js');

function withTempRoot(run) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-shah-config-'));
  try { run(root); }
  finally { fs.rmSync(root, { recursive: true, force: true }); }
}

test('local config reads .env.local and lets process values take precedence', () => {
  withTempRoot((root) => {
    fs.writeFileSync(path.join(root, '.env'), 'SUPABASE_URL=https://base.supabase.co\nSUPABASE_ANON_KEY=base-key\n');
    fs.writeFileSync(path.join(root, '.env.local'), 'SUPABASE_URL=https://local.supabase.co\n');
    const environment = Config.readEnvironment(root, { SUPABASE_ANON_KEY: 'process-key' });
    assert.deepEqual(Config.publicConfig(environment), {
      url: 'https://local.supabase.co',
      key: 'process-key'
    });
  });
});

test('missing environment files return an empty public configuration', () => {
  withTempRoot((root) => {
    assert.deepEqual(Config.publicConfig(Config.readEnvironment(root, {})), { url: '', key: '' });
  });
});

test('privileged Supabase keys are never returned to the browser', () => {
  const serviceJwt = `header.${Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url')}.signature`;
  for (const key of ['sb_secret_not-public', serviceJwt]) {
    assert.deepEqual(Config.publicConfig({ SUPABASE_URL: 'https://safe.supabase.co', SUPABASE_ANON_KEY: key }), {
      url: 'https://safe.supabase.co',
      key: ''
    });
  }
});
