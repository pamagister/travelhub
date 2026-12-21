/**
 * Firebase Authentication for pseudonymous TravelHub accounts.
 *
 * Normal use starts with an anonymous Firebase account. Users may link
 * that account to email/password later; linkWithCredential preserves the
 * Firebase UID and therefore the member identity in every group.
 */
import {
  EmailAuthProvider,
  browserLocalPersistence,
  getAuth,
  linkWithCredential,
  sendPasswordResetEmail,
  setPersistence,
  signInAnonymously,
  signInWithEmailAndPassword,
  unlink,
  type User,
} from 'firebase/auth';
import { getFirebaseApp } from './firebase';

let authInstance: ReturnType<typeof getAuth> | null = null;
let persistenceReady: Promise<void> | null = null;

export function getFirebaseAuth() {
  if (!authInstance) authInstance = getAuth(getFirebaseApp());
  if (!persistenceReady) {
    persistenceReady = setPersistence(authInstance, browserLocalPersistence);
  }
  return authInstance;
}

/** Return the persistent local identity, creating a pseudonymous one if needed. */
export async function ensureAnonymousUser(): Promise<User> {
  const auth = getFirebaseAuth();
  await persistenceReady;
  if (auth.currentUser) return auth.currentUser;
  const result = await signInAnonymously(auth);
  return result.user;
}

/** Upgrade an anonymous account without changing its UID or group memberships. */
export async function secureCurrentAccount(
  email: string,
  password: string,
): Promise<User> {
  const auth = getFirebaseAuth();
  await persistenceReady;
  const user = auth.currentUser;
  if (!user) throw new Error('No active TravelHub identity.');
  if (!user.isAnonymous) throw new Error('This account is already secured.');
  const credential = EmailAuthProvider.credential(email.trim(), password);
  const result = await linkWithCredential(user, credential);
  return result.user;
}

/** Restore an already secured identity on a new browser or after site-data deletion. */
export async function restoreAccount(
  email: string,
  password: string,
): Promise<User> {
  const auth = getFirebaseAuth();
  await persistenceReady;
  const result = await signInWithEmailAndPassword(auth, email.trim(), password);
  return result.user;
}

/**
 * Request a password-reset email for the given address.
 *
 * Firebase resolves silently for unknown addresses when email enumeration
 * protection is enabled, so callers must always show the same neutral
 * confirmation and never reveal whether an account exists for the address.
 */
export async function requestPasswordReset(email: string): Promise<void> {
  const auth = getFirebaseAuth();
  await persistenceReady;
  await sendPasswordResetEmail(auth, email.trim());
}


/** Remove the optional email/password provider while keeping the current Firebase UID. */
export async function removeEmailSecurity(): Promise<User> {
  const auth = getFirebaseAuth();
  await persistenceReady;
  const user = auth.currentUser;
  if (!user) throw new Error('No active TravelHub identity.');
  if (user.isAnonymous) return user;
  return unlink(user, EmailAuthProvider.PROVIDER_ID);
}
