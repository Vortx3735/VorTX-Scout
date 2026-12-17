// Serves the Firebase (client-side) config from environment variables so the
// actual values never have to live in the committed source. Set these in
// your Vercel project's Settings → Environment Variables (and in a local
// .env.local for `vercel dev` — see .env.local.example).
export default function handler(req, res) {
  const {
    FIREBASE_API_KEY,
    FIREBASE_AUTH_DOMAIN,
    FIREBASE_PROJECT_ID,
    FIREBASE_STORAGE_BUCKET,
    FIREBASE_MESSAGING_SENDER_ID,
    FIREBASE_APP_ID
  } = process.env;

  if (!FIREBASE_API_KEY) {
    res.status(500).json({ error: 'Firebase environment variables are not configured on this deployment.' });
    return;
  }

  // Never cache this response — different deployments/environments (preview
  // vs production) can have different Firebase projects configured.
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    apiKey: FIREBASE_API_KEY,
    authDomain: FIREBASE_AUTH_DOMAIN,
    projectId: FIREBASE_PROJECT_ID,
    storageBucket: FIREBASE_STORAGE_BUCKET,
    messagingSenderId: FIREBASE_MESSAGING_SENDER_ID,
    appId: FIREBASE_APP_ID
  });
}
