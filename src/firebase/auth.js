import { auth, db, isFirebaseConfigured } from './config';
import { 
  signInWithEmailAndPassword, 
  signOut, 
  onAuthStateChanged,
  sendPasswordResetEmail
} from 'firebase/auth';
import { collection, getDocs, limit, query } from 'firebase/firestore';

/**
 * Friendly error mapper for Firebase Auth error codes (Email & Password)
 */
export function getAuthErrorMessage(error) {
  if (!error) return 'An unknown authentication error occurred.';
  const code = error.code || '';
  
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password. Please check your credentials and try again.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/user-disabled':
      return 'This admin account has been disabled. Please contact support.';
    case 'auth/too-many-requests':
      return 'Access temporarily blocked due to multiple failed login attempts. Please reset your password or try again later.';
    case 'auth/network-request-failed':
      return 'Network connection error. Please check your internet connection and try again.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not enabled in your Firebase Console. Please enable Email/Password under Authentication > Sign-in method.';
    default:
      return error.message || 'Authentication failed. Please try again.';
  }
}

import { 
  saveSecureSessionJwt, 
  clearSecureSessionJwt, 
  getSecureSessionJwt,
  generateFallbackJwt, 
  parseJwt, 
  isJwtExpired, 
  getLoginRateLimitStatus, 
  recordFailedLoginAttempt, 
  resetLoginRateLimit,
  touchSessionActivity
} from '../utils/jwtSecurity';

/**
 * Verify that the signed-in Firebase user is an authorized administrator.
 * Checks optional VITE_ADMIN_EMAILS allowlist and verifies against server-side Firestore rules.
 */
async function verifyAdminAccess(user) {
  if (!user || !user.email) return false;

  const envAllowlist = (import.meta.env.VITE_ADMIN_EMAILS || '')
    .split(',')
    .map(e => e.trim().toLowerCase())
    .filter(Boolean);

  if (envAllowlist.length > 0 && !envAllowlist.includes(user.email.toLowerCase())) {
    return false;
  }

  if (db) {
    try {
      await getDocs(query(collection(db, 'contactMessages'), limit(1)));
      return true;
    } catch (err) {
      if (err?.code === 'permission-denied' || err?.message?.includes('permission-denied')) {
        return false;
      }
      // Network or transient error: only fail closed if allowlist wasn't matched
      console.warn('Admin verification check warning:', err);
      return false;
    }
  }

  return false;
}

/**
 * Admin Authentication - Email & Password Sign In
 * Uses real Firebase Auth SDK (signInWithEmailAndPassword) and verifies admin authorization
 */
export async function loginUser(email, password) {
  const trimmedEmail = email?.trim() || '';
  
  if (!trimmedEmail || !password) {
    throw new Error('Please enter both email and password.');
  }

  // 1. Enforce Brute-Force Rate Limiting Lockout Guard
  const rateLimit = getLoginRateLimitStatus();
  if (rateLimit.isLocked) {
    const error = new Error(`Security lockout active due to multiple failed login attempts. Please wait ${rateLimit.remainingSeconds} seconds before retrying.`);
    error.code = 'auth/too-many-requests';
    error.remainingSeconds = rateLimit.remainingSeconds;
    throw error;
  }

  if (isFirebaseConfigured && auth) {
    try {
      const userCredential = await signInWithEmailAndPassword(auth, trimmedEmail, password);

      // 2. Verify this account is actually an authorized admin (not just any Firebase Auth user)
      const isAuthorized = await verifyAdminAccess(userCredential.user);
      if (!isAuthorized) {
        await signOut(auth).catch(() => {});
        clearSecureSessionJwt();
        const err = new Error('Access denied: This account is not authorized as an administrator.');
        err.code = 'auth/unauthorized-admin';
        throw err;
      }
      
      // 3. Retrieve the RS256 cryptographically signed JWT ID Token from Google Firebase
      const jwtToken = await userCredential.user.getIdToken();
      
      // 4. Store in secure session vault & record activity
      saveSecureSessionJwt(jwtToken);
      resetLoginRateLimit();
      
      return {
        ...userCredential,
        jwtToken
      };
    } catch (error) {
      recordFailedLoginAttempt();
      const friendlyMsg = error?.code === 'auth/unauthorized-admin'
        ? error.message
        : getAuthErrorMessage(error);
      const customErr = new Error(friendlyMsg);
      customErr.code = error.code;
      throw customErr;
    }
  } else {
    recordFailedLoginAttempt();
    throw new Error('Authentication service is not configured. Please contact the administrator.');
  }
}

/**
 * Admin Authentication - Sign Out (Wipes JWT Session Vault & cached lead data)
 */
export async function logoutUser() {
  clearSecureSessionJwt();
  try {
    localStorage.removeItem('jbc_admin_auth');
    localStorage.removeItem('jbc_contactMessages');
    localStorage.removeItem('jbc_quoteRequests');
  } catch {}
  if (isFirebaseConfigured && auth) {
    try {
      return await signOut(auth);
    } catch (error) {
      console.error('Firebase signout error:', error);
      throw error;
    }
  }
  return Promise.resolve();
}

/**
 * Send Password Reset Email for Admin
 */
export async function resetAdminPassword(email) {
  const trimmedEmail = email?.trim() || '';
  if (!trimmedEmail) {
    throw new Error('Please enter your admin email address to receive the password reset link.');
  }

  if (isFirebaseConfigured && auth) {
    try {
      await sendPasswordResetEmail(auth, trimmedEmail);
      return { success: true, message: `Password reset link sent to ${trimmedEmail}. Please check your inbox.` };
    } catch (error) {
      const friendlyMsg = getAuthErrorMessage(error);
      throw new Error(friendlyMsg);
    }
  } else {
    return { success: true, message: `[Demo Mode] Password reset simulation triggered for ${trimmedEmail}.` };
  }
}

/**
 * Real-time Auth State Listener
 */
export function subscribeToAuthChanges(callback) {
  if (isFirebaseConfigured && auth) {
    return onAuthStateChanged(auth, async (user) => {
      if (user) {
        const isAuthorized = await verifyAdminAccess(user);
        if (!isAuthorized) {
          await signOut(auth).catch(() => {});
          clearSecureSessionJwt();
          callback(null);
          return;
        }
        try {
          const token = await user.getIdToken();
          saveSecureSessionJwt(token);
        } catch (e) {
          console.warn('Failed to cache JWT on auth state change:', e);
        }
      } else {
        clearSecureSessionJwt();
      }
      callback(user);
    });
  } else {
    const local = localStorage.getItem('jbc_admin_auth');
    const token = getSecureSessionJwt();
    if (local && token) {
      try {
        const parsedUser = JSON.parse(local);
        callback(parsedUser);
      } catch {
        clearSecureSessionJwt();
        callback(null);
      }
    } else {
      clearSecureSessionJwt();
      callback(null);
    }
    return () => {};
  }
}

/**
 * Get current authenticated user
 */
export function getCurrentAdminUser() {
  if (isFirebaseConfigured && auth) {
    return auth.currentUser;
  }
  const token = getSecureSessionJwt();
  const local = localStorage.getItem('jbc_admin_auth');
  if (token && local) {
    try {
      return JSON.parse(local);
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Retrieve the current admin user's cryptographically signed JWT ID Token
 * (Standard RFC 7519 JSON Web Token issued and signed with RS256 by Google Firebase or HS256 Vault)
 * 
 * @param {boolean} forceRefresh - If true, forces a network refresh to issue a new JWT
 * @returns {Promise<string|null>} Signed JWT Token string
 */
export async function getAdminJwtToken(forceRefresh = false) {
  if (isFirebaseConfigured && auth && auth.currentUser) {
    try {
      const token = await auth.currentUser.getIdToken(forceRefresh);
      if (token) {
        saveSecureSessionJwt(token);
      }
      return token;
    } catch (err) {
      console.error('Failed to get JWT token:', err);
      return getSecureSessionJwt();
    }
  }
  return getSecureSessionJwt();
}

/**
 * Retrieve detailed JWT Token Result including decoded claims, issuance & expiration time
 * @returns {Promise<import('firebase/auth').IdTokenResult|null>}
 */
export async function getAdminJwtTokenResult(forceRefresh = false) {
  if (isFirebaseConfigured && auth && auth.currentUser) {
    try {
      const result = await auth.currentUser.getIdTokenResult(forceRefresh);
      if (result?.token) {
        saveSecureSessionJwt(result.token);
      }
      return result;
    } catch (err) {
      console.error('Failed to get JWT token result:', err);
      return null;
    }
  }

  // Fallback JWT claims
  const token = getSecureSessionJwt();
  if (token) {
    const parsed = parseJwt(token);
    if (parsed.isValid && parsed.payload) {
      return {
        token,
        claims: parsed.payload,
        authTime: new Date((parsed.payload.auth_time || parsed.payload.iat) * 1000).toISOString(),
        issuedAtTime: new Date(parsed.payload.iat * 1000).toISOString(),
        expirationTime: new Date(parsed.payload.exp * 1000).toISOString(),
        signInProvider: 'jbc_secure_vault'
      };
    }
  }
  return null;
}


