// Shared logic for api/write.js: who may write where. Kept in a separate
// file (the leading underscore stops Vercel from exposing it as a route) so
// it can be unit tested without Firebase.

import { createHash, timingSafeEqual } from 'node:crypto';

// Password tiers. A higher tier can do everything a lower tier can.
export const RANK = { scout: 1, admin: 2, superadmin: 3 };
export const PASSWORD_ENV = { scout: 'SCOUT_PW', admin: 'ADMIN_PW', superadmin: 'SUPER_ADMIN_PW' };

// What each database collection allows, and the lowest tier needed.
//   push   add a new child record
//   remove delete one child record
//   clear  delete the whole collection (set to null)
//   set    replace the whole collection with a value
// Anything not listed here is refused. A new season that adds a record type
// only needs one line here.
export const COLLECTIONS = {
  match:      { push: 'scout', remove: 'admin', clear: 'superadmin' },
  super:      { push: 'scout', remove: 'admin', clear: 'superadmin' },
  pit:        { push: 'scout', remove: 'admin', clear: 'superadmin' },
  pre:        { push: 'scout', remove: 'admin', clear: 'superadmin' },
  gallery:    { push: 'scout', remove: 'scout' },
  schedule:   { set: 'admin' },
  opr_cache:  { set: 'admin' },
  api_config: { set: 'admin' }
};

export const LIMITS = { push: 100 * 1024, set: 1024 * 1024 };

const SEGMENT = /^[A-Za-z0-9_-]{1,128}$/;

function fail(status, error) { return { error: { status, message: error } }; }

export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  // Hash first so both buffers have equal length for timingSafeEqual.
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb);
}

export function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

// Turns a request body into either { error } or { action, need }.
// It does not look at passwords; see authorize().
export function plan(body, env = process.env) {
  if (!isPlainObject(body)) return fail(400, 'Body must be a JSON object');
  const { op, path, value } = body;
  const prefix = env.DB_PREFIX || 'vortx';

  if (typeof path !== 'string') return fail(400, 'path is required');
  const segs = path.split('/');
  if (segs.length < 2 || segs.length > 3 || !segs.every((s) => SEGMENT.test(s))) {
    return fail(400, 'Invalid path');
  }
  const [root, collection, key] = segs;
  if (root !== prefix) return fail(403, 'Path not allowed');
  const rules = Object.prototype.hasOwnProperty.call(COLLECTIONS, collection) ? COLLECTIONS[collection] : null;
  if (!rules) return fail(403, 'Path not allowed');

  if (op === 'push') {
    if (key || !rules.push) return fail(403, 'Operation not allowed here');
    if (!isPlainObject(value)) return fail(400, 'push needs an object value');
    if (JSON.stringify(value).length > LIMITS.push) return fail(413, 'Record too large');
    return { action: { kind: 'push', path, value }, need: rules.push };
  }

  if (op === 'remove') {
    if (!key || !rules.remove) return fail(403, 'Operation not allowed here');
    return { action: { kind: 'remove', path }, need: rules.remove };
  }

  if (op === 'set') {
    if (key) return fail(403, 'Operation not allowed here');
    if (value === null) {
      if (!rules.clear) return fail(403, 'Operation not allowed here');
      return { action: { kind: 'set', path, value: null }, need: rules.clear };
    }
    if (!rules.set) return fail(403, 'Operation not allowed here');
    if (value === undefined) return fail(400, 'set needs a value');
    if (JSON.stringify(value).length > LIMITS.set) return fail(413, 'Value too large');
    return { action: { kind: 'set', path, value }, need: rules.set };
  }

  return fail(400, 'Unknown op');
}

// Checks the password in body.auth against the env vars and returns the
// tier it proves, or an { error }.
export function authenticate(body, env = process.env) {
  const auth = isPlainObject(body) ? body.auth : null;
  const type = isPlainObject(auth) ? auth.type : null;
  const envName = Object.prototype.hasOwnProperty.call(PASSWORD_ENV, type) ? PASSWORD_ENV[type] : null;
  if (!envName) return fail(400, 'Unknown password type');
  const expected = env[envName];
  if (!expected) return fail(500, `${type} password is not configured on this deployment.`);
  if (!safeEqual(auth.password, expected)) return fail(401, 'Invalid password');
  return { tier: type };
}

export function allowed(tier, need) {
  return RANK[tier] >= RANK[need];
}

// Lazily builds the Admin SDK database handle. FIREBASE_SERVICE_ACCOUNT is the
// downloaded service account JSON (raw or base64). The database URL defaults
// to the standard US instance for the project, matching what the web app uses.
let injectedDb = null;
let cachedDb = null;
export function setDbForTests(db) { injectedDb = db; }

export async function getDb(env = process.env) {
  if (injectedDb) return injectedDb;
  if (cachedDb) return cachedDb;
  let raw = (env.FIREBASE_SERVICE_ACCOUNT || '').trim();
  if (!raw) throw Object.assign(new Error('FIREBASE_SERVICE_ACCOUNT is not configured on this deployment.'), { status: 500, expose: true });
  if (!raw.startsWith('{')) raw = Buffer.from(raw, 'base64').toString('utf8');
  const account = JSON.parse(raw);
  const databaseURL = env.FIREBASE_DATABASE_URL || `https://${account.project_id}-default-rtdb.firebaseio.com`;
  const { initializeApp, cert, getApps } = await import('firebase-admin/app');
  const { getDatabase } = await import('firebase-admin/database');
  const app = getApps()[0] || initializeApp({ credential: cert(account), databaseURL });
  cachedDb = getDatabase(app);
  return cachedDb;
}
