let firebaseApp;
let initPromise;
const fs = require('fs');
const path = require('path');

function getCredentials() {
  // Use GOOGLE_APPLICATION_CREDENTIALS if provided (recommended)
  // Otherwise fall back to a minimal env-based config.
  const credPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  return { credPath };
}

async function ensureFirebaseApp() {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    // Modular API (firebase-admin v11+): import from specific subpaths
    // instead of relying on the old single-namespace `require('firebase-admin')`
    // export, which no longer reliably exposes `credential`/`database` in
    // newer major versions.
    const { initializeApp, cert } = require('firebase-admin/app');

    const { credPath } = getCredentials();
    if (!credPath) {
      // If no service account is provided, keep behavior compatible with previous fetch-based approach.
      // We'll just let callers return null / disabled.
      return null;
    }

    const resolvedCredentialPath = path.resolve(credPath);
    const serviceAccount = JSON.parse(fs.readFileSync(resolvedCredentialPath, 'utf8'));

    const databaseURL = process.env.FIREBASE_DATABASE_URL;

    firebaseApp = initializeApp({
      credential: cert(serviceAccount),
      databaseURL
    });

    return firebaseApp;
  })();

  return initPromise;
}

function firebaseRef() {
  // Must be called after ensureFirebaseApp() resolves
  const { getDatabase } = require('firebase-admin/database');
  return getDatabase(firebaseApp).ref('state');
}

async function readStateFromFirebase() {
  const app = await ensureFirebaseApp();
  if (!app) {
    return null;
  }

  const snap = await firebaseRef().get();
  if (!snap.exists()) return null;
  return snap.val();
}

async function syncStateToFirebase(stateSnapshot) {
  const app = await ensureFirebaseApp();
  if (!app) {
    return { enabled: false, reason: 'GOOGLE_APPLICATION_CREDENTIALS is not configured' };
  }

  await firebaseRef().set(stateSnapshot);
  return { enabled: true };
}

module.exports = { readStateFromFirebase, syncStateToFirebase };
