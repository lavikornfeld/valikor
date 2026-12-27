// D1-backed stand-in for the R2 bucket, so the site can run on plain
// Cloudflare Workers with the free D1 database (no R2, no payment method).
// build.mjs strips the leading `export ` keywords and concatenates this
// file before handler.mjs, so it must stay standalone (no imports).
//
// The code uses a small slice of the R2 API: get/put/delete/list/head,
// etag optimistic concurrency (onlyIf etagMatches / etagDoesNotMatch '*'),
// customMetadata, range reads and binary bodies (playlist MP3 tracks).
// One kv table holds every object. Values larger than a D1 row are split
// into chunk rows under a unique etag namespace first; the manifest row is
// then swapped conditionally, so a conditional put stays atomic and
// readers never see a half-written value.

const d1ChunkBytes = 700000;
const d1Buckets = new WeakMap();

export function resolveBucket(env) {
  if (!env) return env;
  if (env.BUCKET || !env.DB) return env;
  let bucket = d1Buckets.get(env.DB);
  if (!bucket) {
    bucket = createD1Bucket(env.DB);
    d1Buckets.set(env.DB, bucket);
  }
  return {...env, BUCKET: bucket};
}

export function createD1Bucket(db) {
  let ready = null;
  const ensure = () => ready ??= db.prepare(
    'CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value BLOB, etag TEXT NOT NULL, meta TEXT, updated_at INTEGER NOT NULL)'
  ).run();
  const toBytes = value => typeof value === 'string'
    ? new TextEncoder().encode(value)
    : value instanceof Uint8Array ? value
    : new Uint8Array(value instanceof ArrayBuffer ? value : value.buffer ?? value);
  const chunkKey = (key, etag, index) => key + '\u0000' + etag + '/' + index;

  async function readRow(key) {
    await ensure();
    return db.prepare('SELECT value, etag, meta FROM kv WHERE key = ?').bind(key).first();
  }

  async function readBytes(key, row) {
    const meta = row.meta ? JSON.parse(row.meta) : {};
    if (!meta.chunks) return {bytes: toBytes(row.value ?? new Uint8Array()), meta};
    const parts = [];
    for (let index = 0; index < meta.chunks; index++) {
      const part = await readRow(chunkKey(key, row.etag, index));
      if (!part) throw new Error('missing chunk for ' + key);
      parts.push(toBytes(part.value ?? new Uint8Array()));
    }
    const bytes = new Uint8Array(meta.size);
    let offset = 0;
    for (const part of parts) { bytes.set(part, offset); offset += part.length; }
    return {bytes, meta};
  }

  function objectFor(key, etag, bytes, meta, range) {
    let body = bytes;
    if (range) body = bytes.subarray(range.offset || 0,
      range.length ? (range.offset || 0) + range.length : undefined);
    return {
      key,
      etag,
      size: bytes.length,
      customMetadata: meta.customMetadata || {},
      body,
      text: async () => new TextDecoder().decode(body),
      json: async () => JSON.parse(new TextDecoder().decode(body)),
      arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength)
    };
  }

  return {
    async get(key, options = {}) {
      const row = await readRow(key);
      if (!row) return null;
      const {bytes, meta} = await readBytes(key, row);
      return objectFor(key, row.etag, bytes, meta, options.range);
    },
    async head(key) {
      const row = await readRow(key);
      if (!row) return null;
      const meta = row.meta ? JSON.parse(row.meta) : {};
      return {key, etag: row.etag, size: meta.size ?? toBytes(row.value ?? new Uint8Array()).length,
        customMetadata: meta.customMetadata || {}};
    },
    async put(key, value, options = {}) {
      await ensure();
      const bytes = toBytes(value);
      const etag = crypto.randomUUID();
      const meta = {customMetadata: options.customMetadata || {}, size: bytes.length};
      let stored = bytes;
      if (bytes.length > d1ChunkBytes) {
        meta.chunks = Math.ceil(bytes.length / d1ChunkBytes);
        stored = new Uint8Array();
        const statements = [];
        for (let index = 0; index < meta.chunks; index++) {
          statements.push(db.prepare(
            'INSERT INTO kv (key, value, etag, meta, updated_at) VALUES (?, ?, ?, NULL, ?)'
          ).bind(chunkKey(key, etag, index),
            bytes.subarray(index * d1ChunkBytes, (index + 1) * d1ChunkBytes), etag, Date.now()));
        }
        await db.batch(statements);
      }
      const onlyIf = options.onlyIf || {};
      let result;
      if (onlyIf.etagDoesNotMatch === '*') {
        result = await db.prepare(
          'INSERT INTO kv (key, value, etag, meta, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(key) DO NOTHING'
        ).bind(key, stored, etag, JSON.stringify(meta), Date.now()).run();
      } else if (onlyIf.etagMatches) {
        result = await db.prepare(
          'UPDATE kv SET value = ?, etag = ?, meta = ?, updated_at = ? WHERE key = ? AND etag = ?'
        ).bind(stored, etag, JSON.stringify(meta), Date.now(), key, onlyIf.etagMatches).run();
      } else {
        result = await db.prepare(
          'INSERT INTO kv (key, value, etag, meta, updated_at) VALUES (?, ?, ?, ?, ?) ' +
          'ON CONFLICT(key) DO UPDATE SET value = excluded.value, etag = excluded.etag, meta = excluded.meta, updated_at = excluded.updated_at'
        ).bind(key, stored, etag, JSON.stringify(meta), Date.now()).run();
      }
      if (!result?.meta?.changes) {
        if (meta.chunks) await this.delete(
          Array.from({length: meta.chunks}, (_, index) => chunkKey(key, etag, index))).catch(() => {});
        return null;
      }
      return objectFor(key, etag, bytes, meta);
    },
    async delete(keys) {
      await ensure();
      for (const key of Array.isArray(keys) ? keys : [keys]) {
        const row = key.includes('\u0000') ? null : await readRow(key).catch(() => null);
        const meta = row?.meta ? JSON.parse(row.meta) : {};
        await db.prepare('DELETE FROM kv WHERE key = ?').bind(key).run();
        if (meta.chunks) {
          await db.batch(Array.from({length: meta.chunks}, (_, index) =>
            db.prepare('DELETE FROM kv WHERE key = ?').bind(chunkKey(key, row.etag, index))));
        }
      }
    },
    async list(options = {}) {
      await ensure();
      const prefix = options.prefix || '';
      const limit = Math.min(options.limit || 1000, 1000);
      const {results} = await db.prepare(
        'SELECT key, etag, meta, length(value) AS stored FROM kv ' +
        'WHERE substr(key, 1, length(?)) = ? AND instr(key, char(0)) = 0 AND key > ? ' +
        'ORDER BY key LIMIT ?'
      ).bind(prefix, prefix, options.cursor || '', limit + 1).all();
      const truncated = results.length > limit;
      const objects = results.slice(0, limit).map(row => {
        const meta = row.meta ? JSON.parse(row.meta) : {};
        return {key: row.key, etag: row.etag, size: meta.size ?? row.stored,
          customMetadata: meta.customMetadata || {}};
      });
      return {objects, truncated, cursor: truncated ? objects[objects.length - 1].key : undefined};
    }
  };
}
