import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  startAuthentication,
  startRegistration,
  browserSupportsWebAuthn,
  platformAuthenticatorIsAvailable,
} from '@simplewebauthn/browser';
import {
  checkAuthSession,
  clearAuthToken,
  clearBiometricEnabledFlag,
  finishBiometricEnrollment,
  finishBiometricLogin,
  finishBiometricRegistration,
  getBiometricEnabledFlag,
  getOrCreateLearnerProfileId,
  getStoredAuthToken,
  loginWithPassword as loginWithPasswordApi,
  logoutBiometric,
  registerPasswordAccount as registerPasswordAccountApi,
  setBiometricEnabledFlag,
  startBiometricEnrollment,
  startBiometricLogin,
  startBiometricRegistration,
  storeAuthToken,
  type BiometricAuthSession,
  type BiometricEnabledFlag,
  type BiometricRegistrationProfile,
} from '../services/api';
import {
  completeAccountOnboarding,
  fetchAccountCapabilities,
  logoutAccount,
  updateAccountProfile,
  uploadAccountAvatar,
  type AccountCapabilities,
  type OnboardingPayload,
} from '../services/accountApi';
import { captureInviteFromCurrentUrl } from '../services/roomInviteHelper';
import type { CEFRLevel } from '../types/media';

const FINGERPRINT_HINT_KEY = 'df_biometric_hint_v1';

/**
 * The device's biometric prompt did not complete. `rejected` covers an
 * unrecognised finger, a dismissed prompt, the device's own timeout and
 * "no matching passkey on this device" — the browser reports them all as
 * the same NotAllowedError, so they cannot be told apart here.
 * `unavailable` means this origin may not use WebAuthn at all.
 * `timeout` means the device never answered within CEREMONY_TIMEOUT_MS.
 * Errors reported by the server are thrown unchanged (BiometricApiError,
 * carrying a `code` the UI can branch on).
 */
export type BiometricCeremonyFailReason = 'rejected' | 'unavailable' | 'timeout';

/** Upper bound for the device prompt: a device that never answers must not
 *  leave the dialog in "scanning" forever. */
const CEREMONY_TIMEOUT_MS = 90_000;

export class BiometricCeremonyError extends Error {
  readonly reason: BiometricCeremonyFailReason;

  constructor(reason: BiometricCeremonyFailReason) {
    super(reason);
    this.name = 'BiometricCeremonyError';
    this.reason = reason;
  }
}

function ceremonyFailReason(err: unknown): BiometricCeremonyFailReason {
  if (err instanceof BiometricCeremonyError) return err.reason;
  if (err instanceof Error && (err.name === 'SecurityError' || err.name === 'NotSupportedError')) {
    return 'unavailable';
  }
  return 'rejected';
}

/** The browser offers no way to cancel a pending WebAuthn prompt, so a late
 *  answer is simply left to resolve on its own; the caller has already moved on. */
function withCeremonyTimeout<T>(ceremony: Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new BiometricCeremonyError('timeout')), CEREMONY_TIMEOUT_MS);
    ceremony.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

/** Read the OAuth result out of the URL: `#token=…` after a Google redirect
 *  (the fragment never reaches servers/logs) and `?authError=…` on failure. */
function readOAuthResultFromUrl(): { token?: string; error?: string } {
  try {
    const params = new URLSearchParams(window.location.search);
    const error = params.get('authError') || undefined;
    const hash = window.location.hash.replace(/^#/, '');
    let token: string | undefined;
    if (hash.startsWith('token=')) {
      token = decodeURIComponent(hash.slice('token='.length)) || undefined;
    }
    return { token, error };
  } catch {
    return {};
  }
}

function clearOAuthResultFromUrl(): void {
  try {
    const url = new URL(window.location.href);
    let touched = false;
    for (const key of ['authError', 'googleAuth', 'newAccount']) {
      if (url.searchParams.has(key)) {
        url.searchParams.delete(key);
        touched = true;
      }
    }
    if (touched) {
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    }
    if (window.location.hash.startsWith('#token=')) {
      window.history.replaceState(null, '', url.pathname + url.search);
    }
  } catch {
    // Ignore
  }
}

interface AuthContextValue {
  /** null = signed out / unknown yet */
  session: BiometricAuthSession | null;
  /** true while restoring the session on app load */
  initializing: boolean;
  /** does this browser/device support biometric WebAuthn at all */
  biometricSupported: boolean;
  /** has any fingerprint been registered on this device before */
  hasLocalHint: boolean;
  /** server capabilities (database / google / passkey gating for the UI) */
  capabilities: AccountCapabilities | null;
  /** true when THIS page load completed a Google OAuth redirect */
  googleJustSignedIn: boolean;
  /** error arriving back from a failed Google redirect */
  authError: string | null;
  clearAuthError: () => void;
  /** register the fingerprint (first time) and sign in; may also store the
   *  chosen password so username+password sign-in works afterwards */
  registerFingerprint: (
    userId: string,
    deviceName: string,
    profile?: BiometricRegistrationProfile,
    password?: string
  ) => Promise<void>;
  /** recognise the fingerprint (later visits) and sign in */
  loginWithFingerprint: (options?: { username?: string }) => Promise<void>;
  /** sign in with the exact username (or email) + password chosen at registration */
  loginWithPassword: (username: string, password: string) => Promise<void>;
  /** create the full account without WebAuthn (username + email + password).
   *  Biometric sign-in stays OFF until the user enables it from the side menu. */
  registerPasswordAccount: (payload: {
    username: string;
    email: string;
    country: string;
    german_level: string;
    password: string;
  }) => Promise<void>;
  /** Opt-in ceremony: attach a passkey to the CURRENTLY signed-in account
   *  (side menu → تفعيل الدخول بالبصمة). Never creates a new account. */
  enableBiometricForCurrentUser: (deviceName?: string) => Promise<void>;
  /** has THIS device completed the biometric opt-in (gates the login-screen
   *  fingerprint button) */
  biometricEnabledFlag: BiometricEnabledFlag | null;
  /** clear the local opt-in flag (sign-out / account deletion) */
  forgetBiometricFlag: () => void;
  /** finish the onboarding wizard: username, country, German level, avatar */
  completeOnboarding: (payload: OnboardingPayload) => Promise<void>;
  /** update permitted profile fields (username is immutable) */
  updateProfile: (patch: { display_name?: string; country?: string; german_level?: string; avatarDataUrl?: string }) => Promise<void>;
  /** increments whenever profile name/level/country/avatar changes so every view syncs immediately */
  profileVersion: number;
  /** re-read the session + profile from the server */
  refreshSession: () => Promise<void>;
  /** begin the Google OAuth redirect (sign-in or, when signed in, link mode) */
  startGoogleSignIn: (mode?: 'signin' | 'link') => void;
  signOut: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function readLocalHint(): boolean {
  try {
    return localStorage.getItem(FINGERPRINT_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<BiometricAuthSession | null>(null);
  const [initializing, setInitializing] = useState(true);
  // Known synchronously at first render — the "unsupported" notice must not flash for a frame
  const [biometricSupported, setBiometricSupported] = useState<boolean>(() => {
    try {
      return browserSupportsWebAuthn();
    } catch {
      return false;
    }
  });
  const [hasLocalHint, setHasLocalHint] = useState(false);
  /** device-level biometric opt-in flag (side menu → تفعيل الدخول بالبصمة);
   *  gates the login-screen fingerprint button per the owner's flow */
  const [biometricFlag, setBiometricFlag] = useState<BiometricEnabledFlag | null>(null);
  const [capabilities, setCapabilities] = useState<AccountCapabilities | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  /** true only when a Google redirect delivered a token in THIS page load —
   *  used to auto-enter the workspace right after the OAuth round-trip. A
   *  merely *restored* session (stored token) never unlocks automatically:
   *  the biometric gate stays the intended entry. */
  const [googleJustSignedIn, setGoogleJustSignedIn] = useState(false);
  const [profileVersion, setProfileVersion] = useState(0);

  useEffect(() => {
    setHasLocalHint(readLocalHint());
    setBiometricFlag(getBiometricEnabledFlag());

    // Capabilities gate the UI (Google button, account features)
    void fetchAccountCapabilities()
      .then((caps) => setCapabilities(caps))
      .catch(() => setCapabilities(null));

    // Google OAuth redirect result
    const oauth = readOAuthResultFromUrl();
    if (oauth.error) {
      setAuthError(oauth.error);
    }
    if (oauth.token) {
      storeAuthToken(oauth.token);
      setGoogleJustSignedIn(true);
    }
    if (oauth.token || oauth.error) {
      clearOAuthResultFromUrl();
    }

    // Restore session silently: a stored token means the fingerprint was
    // recognised before — the user re-enters the workspace without a new tap
    // until the 30-day session expires.
    const token = getStoredAuthToken();
    if (!token) {
      setInitializing(false);
      return;
    }
    void checkAuthSession(token)
      .then((restored) => {
        if (restored) {
          setSession(restored);
        } else {
          clearAuthToken();
        }
      })
      .catch(() => clearAuthToken())
      .finally(() => setInitializing(false));
  }, []);

  const registerFingerprint = useCallback(
    async (userId: string, deviceName: string, profile?: BiometricRegistrationProfile, password?: string) => {
      // Reuse the device's stable learner id (the 2.0 learning profile id)
      // instead of an empty one: after a server-side data wipe the fingerprint
      // is re-enrolled under the SAME account, so the phone replaces its
      // existing passkey for this site rather than accumulating new ones.
      const stableUserId = userId || getOrCreateLearnerProfileId();
      const { userId: confirmedUserId, options } = await startBiometricRegistration(stableUserId, deviceName);
      let attResp: Awaited<ReturnType<typeof startRegistration>>;
      try {
        attResp = await withCeremonyTimeout(startRegistration({ optionsJSON: options }));
      } catch (err) {
        throw new BiometricCeremonyError(ceremonyFailReason(err));
      }
      const result = await finishBiometricRegistration(
        confirmedUserId,
        attResp as Parameters<typeof finishBiometricRegistration>[1],
        deviceName,
        profile,
        password
      );
      storeAuthToken(result.token);
      try {
        localStorage.setItem(FINGERPRINT_HINT_KEY, '1');
      } catch {
        // Ignore quota errors
      }
      setHasLocalHint(true);
      setSession({
        userId: result.userId,
        displayName: 'DeutschFlow Learner',
        username: result.username,
        profileComplete: result.profileComplete,
      });
    },
    []
  );

  const loginWithFingerprint = useCallback(async (options?: { username?: string }) => {
    const loginStart = await startBiometricLogin(options?.username ? { username: options.username } : undefined);
    let asseResp: Awaited<ReturnType<typeof startAuthentication>>;
    try {
      asseResp = await withCeremonyTimeout(startAuthentication({ optionsJSON: loginStart.options }));
    } catch (err) {
      throw new BiometricCeremonyError(ceremonyFailReason(err));
    }
    const result = await finishBiometricLogin(
      asseResp as Parameters<typeof finishBiometricLogin>[0],
      loginStart.requestId
    );
    storeAuthToken(result.token);
    try {
      localStorage.setItem(FINGERPRINT_HINT_KEY, '1');
    } catch {
      // Ignore quota errors
    }
    setHasLocalHint(true);
    setSession({
      userId: result.userId,
      displayName: result.displayName,
      username: result.username,
      profileComplete: result.profileComplete,
    });
  }, []);

  const loginWithPassword = useCallback(async (username: string, password: string) => {
    const result = await loginWithPasswordApi(username, password);
    storeAuthToken(result.token);
    try {
      localStorage.setItem(FINGERPRINT_HINT_KEY, '1');
    } catch {
      // Ignore quota errors
    }
    setHasLocalHint(true);
    setSession({
      userId: result.userId,
      displayName: result.displayName,
      profileComplete: true,
    });
  }, []);

  const registerPasswordAccount = useCallback(
    async (payload: {
      username: string;
      email: string;
      country: string;
      german_level: string;
      password: string;
    }) => {
      const result = await registerPasswordAccountApi(payload);
      storeAuthToken(result.token);
      try {
        localStorage.setItem(FINGERPRINT_HINT_KEY, '1');
      } catch {
        // Ignore quota errors
      }
      setHasLocalHint(true);
      // Per the owner's flow, registration never enables biometrics — the
      // user opts in later from the side menu, so a first-time visitor can
      // never enter through the fingerprint button alone.
      clearBiometricEnabledFlag();
      setBiometricFlag(null);
      setSession({
        userId: result.userId,
        displayName: result.displayName,
        username: payload.username,
        profileComplete: true,
      });
    },
    []
  );

  const enableBiometricForCurrentUser = useCallback(
    async (deviceName?: string) => {
      if (!session) throw new Error('سجّل الدخول أولاً لتفعيل الدخول بالبصمة.');
      const { enrollKey, options } = await startBiometricEnrollment();
      let attResp: Awaited<ReturnType<typeof startRegistration>>;
      try {
        attResp = await withCeremonyTimeout(startRegistration({ optionsJSON: options }));
      } catch (err) {
        throw new BiometricCeremonyError(ceremonyFailReason(err));
      }
      const result = await finishBiometricEnrollment(
        enrollKey,
        attResp as Parameters<typeof finishBiometricEnrollment>[1],
        deviceName || 'القائمة الجانبية'
      );
      if (result.enabled) {
        const flag: BiometricEnabledFlag = {
          userId: session.userId,
          username: session.username,
          at: Date.now(),
        };
        setBiometricEnabledFlag(flag);
        setBiometricFlag(flag);
      }
    },
    [session]
  );

  const forgetBiometricFlag = useCallback(() => {
    clearBiometricEnabledFlag();
    setBiometricFlag(null);
  }, []);

  const notifyProfileUpdated = useCallback(() => {
    setProfileVersion((v) => v + 1);
    try {
      window.dispatchEvent(new CustomEvent('deutschflow:profile-updated'));
    } catch {
      // Ignore outside browser
    }
  }, []);

  const completeOnboarding = useCallback(
    async (payload: OnboardingPayload) => {
      if (!session) throw new Error('لا توجد جلسة نشطة.');
      const profile = await completeAccountOnboarding(payload);
      setSession((prev) =>
        prev
          ? {
              ...prev,
              username: profile.username,
              displayName: profile.display_name || prev.displayName,
              profileComplete: true,
            }
          : prev
      );
      notifyProfileUpdated();
    },
    [session, notifyProfileUpdated]
  );

  const updateProfile = useCallback(
    async (patch: { display_name?: string; country?: string; german_level?: string; avatarDataUrl?: string }) => {
      if (!session) throw new Error('لا توجد جلسة نشطة.');
      const { avatarDataUrl, ...fields } = patch;
      // An avatar-only update must never hit PATCH /profile — the server
      // rejects empty patches ("لا توجد حقول صالحة"). Photo-only saves go
      // straight to the dedicated avatar endpoint.
      const hasProfileFields =
        fields.display_name !== undefined ||
        fields.country !== undefined ||
        fields.german_level !== undefined;
      let updatedDisplayName: string | undefined;
      if (hasProfileFields) {
        const updated = await updateAccountProfile({
          display_name: fields.display_name,
          country: fields.country,
          german_level: fields.german_level as CEFRLevel | undefined,
        });
        updatedDisplayName = updated.display_name;
      }
      if (avatarDataUrl) {
        const mime = avatarDataUrl.slice(5, avatarDataUrl.indexOf(';')) || 'image/jpeg';
        await uploadAccountAvatar({ data: avatarDataUrl, mime });
      }
      if (updatedDisplayName !== undefined) {
        setSession((prev) =>
          prev ? { ...prev, displayName: updatedDisplayName || prev.displayName } : prev
        );
      }
      notifyProfileUpdated();
    },
    [session, notifyProfileUpdated]
  );

  const refreshSession = useCallback(async () => {
    const token = getStoredAuthToken();
    if (!token) return;
    const restored = await checkAuthSession(token);
    setSession(restored);
    notifyProfileUpdated();
  }, [notifyProfileUpdated]);

  const startGoogleSignIn = useCallback((mode: 'signin' | 'link' = 'signin') => {
    const invite = captureInviteFromCurrentUrl(false);
    const params = new URLSearchParams();
    if (mode === 'link') params.set('mode', 'link');
    if (invite) params.set('invite', invite);
    const qs = params.toString();
    window.location.href = qs ? `/api/auth/google/start?${qs}` : '/api/auth/google/start';
  }, []);

  const signOut = useCallback(() => {
    // FINAL sync flush BEFORE the token is discarded (owner requirement):
    // any pending learning data reaches the account first, then the session
    // is revoked server-side and the token dropped. Best-effort — offline
    // sign-out still works and the local snapshot keeps its data.
    void (async () => {
      try {
        const { flushSyncNow } = await import('../services/syncFlush');
        await flushSyncNow();
      } catch {
        // never block sign-out on the flush
      }
      void logoutAccount();
      void logoutBiometric();
      clearAuthToken();
      setSession(null);
    })();
  }, []);
  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      initializing,
      biometricSupported,
      hasLocalHint,
      capabilities,
      googleJustSignedIn,
      authError,
      clearAuthError: () => setAuthError(null),
      registerFingerprint,
      loginWithFingerprint,
      loginWithPassword,
      registerPasswordAccount,
      enableBiometricForCurrentUser,
      biometricEnabledFlag: biometricFlag,
      forgetBiometricFlag,
      completeOnboarding,
      updateProfile,
      profileVersion,
      refreshSession,
      startGoogleSignIn,
      signOut,
    }),
    [
      session,
      initializing,
      biometricSupported,
      hasLocalHint,
      capabilities,
      googleJustSignedIn,
      authError,
      registerFingerprint,
      loginWithFingerprint,
      loginWithPassword,
      registerPasswordAccount,
      enableBiometricForCurrentUser,
      biometricFlag,
      forgetBiometricFlag,
      completeOnboarding,
      updateProfile,
      profileVersion,
      refreshSession,
      startGoogleSignIn,
      signOut,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}

/** Is a platform authenticator (device fingerprint) available on this device? */
export async function isPlatformAuthenticatorAvailable(): Promise<boolean> {
  if (!browserSupportsWebAuthn()) return false;
  try {
    return await platformAuthenticatorIsAvailable();
  } catch {
    return false;
  }
}
