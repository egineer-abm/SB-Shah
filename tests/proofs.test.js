const test = require('node:test');
const assert = require('node:assert/strict');
const Proofs = require('../js/proofs.js');

test('proof files allow supported image and PDF types up to 5 MB', () => {
  assert.equal(Proofs.validate({ name: 'receipt.pdf', type: 'application/pdf', size: Proofs.MAX_BYTES }), null);
  assert.equal(Proofs.validate({ name: 'receipt.png', type: 'image/png', size: 1024 }), null);
});

test('proof file validation rejects empty, oversized, and unsupported files', () => {
  assert.match(Proofs.validate(null), /Choose a file/);
  assert.match(Proofs.validate({ name: 'receipt.txt', type: 'text/plain', size: 10 }), /not a PDF or image/);
  assert.match(Proofs.validate({ name: 'large.pdf', type: 'application/pdf', size: Proofs.MAX_BYTES + 1 }), /larger than 5 MB/);
});

test('proof uploads keep the user and day scope and sanitize file names', async () => {
  let bucketName;
  let storedPath;
  const client = { storage: { from(name) {
    bucketName = name;
    return { async upload(path) { storedPath = path; return { error: null }; } };
  } } };
  const files = await Proofs.upload(client, 'user-id', 'day-id', [
    { name: '../receipt photo?.pdf', type: 'application/pdf', size: 25 }
  ]);
  assert.equal(bucketName, 'proofs');
  assert.match(storedPath, /^user-id\/day-id\//);
  assert.match(storedPath, /receipt_photo_\.pdf$/);
  assert.equal(files[0].storage_path, storedPath);
});

test('failed multi-file upload exposes paths when rollback cannot remove them', async () => {
  const client = { storage: { from() {
    return {
      async upload() { return { error: null }; },
      async remove() { return { error: new Error('storage unavailable') }; }
    };
  } } };
  await assert.rejects(
    Proofs.upload(client, 'user-id', 'day-id', [
      { name: 'saved.pdf', type: 'application/pdf', size: 25 },
      { name: 'blocked.txt', type: 'text/plain', size: 10 }
    ]),
    (error) => error.unlinkedProofs?.length === 1 && /cleanup failed/.test(error.message)
  );
});
