import { initializeApp, getApps } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';
import { getAuth } from 'firebase/auth';
import { getStorage } from 'firebase/storage';
import {
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
  ReCaptchaV3Provider,
} from 'firebase/app-check';

// Firebase configuration from environment variables
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

// Check if Firebase is properly configured with real credentials
export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey &&
  firebaseConfig.apiKey !== 'your_api_key_here' &&
  firebaseConfig.projectId &&
  firebaseConfig.projectId !== 'your_project_id'
);

let app = null;
let db = null;
let auth = null;
let storage = null;
let appCheck = null;

const recaptchaSiteKey =
  import.meta.env.VITE_RECAPTCHA_SITE_KEY || '6Lf5NVYuAAAAABqetBtY9zURsgoHxPxD2YdN0p6k';

if (isFirebaseConfigured) {
  try {
    app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];

    if (typeof window !== 'undefined' && recaptchaSiteKey) {
      try {
        const provider =
          import.meta.env.VITE_RECAPTCHA_PROVIDER === 'v3'
            ? new ReCaptchaV3Provider(recaptchaSiteKey)
            : new ReCaptchaEnterpriseProvider(recaptchaSiteKey);

        appCheck = initializeAppCheck(app, {
          provider,
          isTokenAutoRefreshEnabled: true,
        });
      } catch (appCheckErr) {
        console.warn('Firebase App Check initialization warning:', appCheckErr);
      }
    }

    db = getFirestore(app);
    auth = getAuth(app);
    storage = getStorage(app);
  } catch (err) {
    console.warn('Firebase initialization warning:', err);
  }
}

export { app, db, auth, storage, appCheck };
