// S.B. Shah proof files: invoice, receipt photo or PDF.
// Private bucket 'proofs'. Path is <user_id>/<day_id>/<unique>-<file name>,
// so the storage policy can check the first folder against auth.uid().
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SBShahProofs = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const BUCKET = 'proofs';
  const MAX_BYTES = 5 * 1024 * 1024;
  const ALLOWED = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

  function validate(file) {
    if (!file) return 'Choose a file first.';
    if (ALLOWED.indexOf(file.type) === -1) return `${file.name} is not a PDF or image.`;
    if (file.size > MAX_BYTES) return `${file.name} is larger than 5 MB.`;
    return null;
  }

  function safeName(name) {
    const cleaned = String(name || 'file')
      .replace(/[^A-Za-z0-9._-]+/g, '_')
      .replace(/^_+|_+$/g, '');
    return (cleaned || 'file').slice(-80);
  }

  function uniqueId() {
    const cryptoApi = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
    if (cryptoApi && typeof cryptoApi.randomUUID === 'function') return cryptoApi.randomUUID();
    return `f${Date.now()}${Math.random().toString(16).slice(2, 10)}`;
  }

  function buildPath(userId, dayId, file) {
    return `${userId}/${dayId}/${uniqueId()}-${safeName(file.name)}`;
  }

  async function upload(client, userId, dayId, files) {
    const saved = [];
    for (const file of files || []) {
      const problem = validate(file);
      if (problem) await failUpload(client, saved, new Error(problem));
      const path = buildPath(userId, dayId, file);
      const { error } = await client.storage.from(BUCKET).upload(path, file, {
        cacheControl: '3600',
        contentType: file.type,
        upsert: false
      });
      if (error) await failUpload(client, saved, error);
      saved.push({
        storage_path: path,
        file_name: file.name,
        mime_type: file.type,
        size_bytes: file.size
      });
    }
    return saved;
  }

  async function failUpload(client, saved, cause) {
    try {
      await remove(client, saved.map((item) => item.storage_path));
    } catch (cleanupError) {
      const failure = new Error(`${cause.message || String(cause)}; uploaded proof cleanup failed: ${cleanupError.message || String(cleanupError)}`);
      failure.cause = cause;
      failure.unlinkedProofs = saved;
      throw failure;
    }
    throw cause;
  }

  async function remove(client, paths) {
    const list = (paths || []).filter(Boolean);
    if (!list.length) return;
    const { error } = await client.storage.from(BUCKET).remove(list);
    if (error) throw error;
  }

  async function signedUrl(client, path) {
    const { data, error } = await client.storage.from(BUCKET).createSignedUrl(path, 300);
    if (error) throw error;
    return data && data.signedUrl;
  }

  function formatSize(bytes) {
    const value = Number(bytes) || 0;
    if (value >= 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`;
    if (value >= 1024) return `${Math.round(value / 1024)} KB`;
    return `${value} B`;
  }

  return { BUCKET, MAX_BYTES, ALLOWED, validate, upload, remove, signedUrl, formatSize, safeName };
});
