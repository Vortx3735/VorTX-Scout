// Password-checked writes to Firebase. The browser no longer writes to the
// database directly: database rules deny all client writes, and this function
// (which uses the Admin SDK and so bypasses the rules) performs the write only
// after checking the scout, admin or super admin password and what that
// password is allowed to touch. See _write-core.js for the permission table.
//
// Request:  POST /api/write  { op: 'push'|'set'|'remove', path, value?, auth: { type, password } }
// Response: 200 { ok: true, key? } or { error } with 400, 401, 403, 413 or 500.

import { plan, authenticate, allowed, getDb } from './_write-core.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const body = req.body;

  const who = authenticate(body);
  if (who.error) {
    res.status(who.error.status).json({ error: who.error.message });
    return;
  }

  const p = plan(body);
  if (p.error) {
    res.status(p.error.status).json({ error: p.error.message });
    return;
  }

  if (!allowed(who.tier, p.need)) {
    res.status(403).json({ error: `This action needs the ${p.need} password.` });
    return;
  }

  try {
    const db = await getDb();
    const { kind, path, value } = p.action;
    let key;
    if (kind === 'push') {
      const ref = db.ref(path).push();
      await ref.set(value);
      key = ref.key;
    } else if (kind === 'set') {
      await db.ref(path).set(value);
    } else {
      await db.ref(path).remove();
    }
    // Audit trail in the Vercel function logs. Never logs passwords or values.
    console.log(`write ${kind} ${path} as ${who.tier}`);
    res.status(200).json(key ? { ok: true, key } : { ok: true });
  } catch (e) {
    console.error('write failed:', e && e.message);
    res.status(e && e.status ? e.status : 500).json({ error: e && e.expose ? e.message : 'Database write failed' });
  }
}
