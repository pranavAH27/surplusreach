// Firebase Authentication, loaded on demand so the app still runs (with built-in email/password sign-in) when no keys are set.
const cfg = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
}
export const firebaseEnabled = Boolean(cfg.apiKey && cfg.projectId)

let ready
function load() {
  if (!ready) {
    ready = Promise.all([import('firebase/app'), import('firebase/auth')]).then(([app, auth]) => {
      const instance = app.getApps().length ? app.getApp() : app.initializeApp(cfg)
      return { auth: auth.getAuth(instance), m: auth }
    })
  }
  return ready
}

const MESSAGES = {
  'auth/invalid-credential': 'Incorrect email or password.',
  'auth/wrong-password': 'Incorrect email or password.',
  'auth/user-not-found': 'Incorrect email or password.',
  'auth/invalid-email': 'Enter a valid email address.',
  'auth/email-already-in-use': 'That email already has an account. Sign in instead.',
  'auth/weak-password': 'Choose a password with at least 8 characters.',
  'auth/too-many-requests': 'Too many attempts. Wait a few minutes and try again.',
  'auth/popup-closed-by-user': '',
  'auth/cancelled-popup-request': '',
  'auth/popup-blocked': 'Your browser blocked the Google sign-in window. Allow pop-ups and try again.',
  'auth/network-request-failed': 'Network problem. Check your connection and try again.',
  'auth/operation-not-allowed': 'This sign-in method is not enabled in the Firebase console yet.',
  'auth/unauthorized-domain': 'This domain is not authorised in the Firebase console (Authentication > Settings > Authorised domains).',
}
export function firebaseMessage(err) {
  if (err?.code && err.code in MESSAGES) return MESSAGES[err.code]
  return err?.message || 'Sign-in failed. Please try again.'
}

export async function fbSignIn(email, password) {
  const { auth, m } = await load()
  return (await m.signInWithEmailAndPassword(auth, email, password)).user
}
export async function fbSignUp(email, password, name) {
  const { auth, m } = await load()
  const { user } = await m.createUserWithEmailAndPassword(auth, email, password)
  if (name) await m.updateProfile(user, { displayName: name })
  await m.sendEmailVerification(user)
  return user
}
export async function fbGoogle() {
  const { auth, m } = await load()
  return (await m.signInWithPopup(auth, new m.GoogleAuthProvider())).user
}
export async function fbResendVerification() {
  const { auth, m } = await load()
  if (auth.currentUser) await m.sendEmailVerification(auth.currentUser)
}
export async function fbReset(email) {
  const { auth, m } = await load()
  await m.sendPasswordResetEmail(auth, email)
}
/** Reloads the Firebase user and returns a fresh ID token, plus whether the email is verified. */
export async function fbCurrentToken() {
  const { auth } = await load()
  if (!auth.currentUser) return null
  await auth.currentUser.reload()
  return { token: await auth.currentUser.getIdToken(true), verified: auth.currentUser.emailVerified, email: auth.currentUser.email }
}
export async function fbIdToken(user) { return user.getIdToken() }
export async function fbSignOut() {
  if (!firebaseEnabled) return
  const { auth, m } = await load()
  await m.signOut(auth)
}
