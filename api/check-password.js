// Validates a password server-side so the real values never reach the
// client. Set SCOUT_PW, ADMIN_PW and SUPER_ADMIN_PW in your Vercel
// project's Settings → Environment Variables (see .env.local.example
// for local dev with `vercel dev`).
export default function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const { type, password } = req.body || {};

  const validTypes = { scout: 'SCOUT_PW', admin: 'ADMIN_PW', superadmin: 'SUPER_ADMIN_PW' };
  const envKey = validTypes[type];

  if (!envKey) {
    res.status(400).json({ error: 'Unknown password type' });
    return;
  }

  const expected = process.env[envKey];
  if (!expected) {
    res.status(500).json({ error: `${type} password is not configured on this deployment.` });
    return;
  }

  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({ valid: password === expected });
}
