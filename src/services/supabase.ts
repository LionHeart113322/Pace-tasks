import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type AuthChangeEvent, type Session, type SupabaseClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import { Linking, Platform } from 'react-native';

type SupabaseSessionStorage = {
  getItem: (key: string) => Promise<string | null>;
  removeItem: (key: string) => Promise<void>;
  setItem: (key: string, value: string) => Promise<void>;
};

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
const SUPABASE_REDIRECT_URL = process.env.EXPO_PUBLIC_SUPABASE_REDIRECT_URL ?? 'checkinmvp://auth/callback';
const SUPABASE_WEB_REDIRECT_URL = process.env.EXPO_PUBLIC_SUPABASE_WEB_REDIRECT_URL;
const SESSION_STORAGE_KEY = 'reminder-app-supabase-auth-v1';
const SECURE_STORE_SERVICE = 'reminder-app-auth';
const AUTH_TIMEOUT_MS = 15000;

let cachedClient: SupabaseClient | null = null;

function isWebPlatform(): boolean {
  return Platform.OS === 'web';
}

function normalizeProviderValue(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, timeoutMessage: string): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(new Error(timeoutMessage));
    }, timeoutMs);
  });

  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timeoutId) {
      clearTimeout(timeoutId);
    }
  });
}

function getWebRedirectUrl(): string {
  if (SUPABASE_WEB_REDIRECT_URL && SUPABASE_WEB_REDIRECT_URL.trim().length > 0) {
    return SUPABASE_WEB_REDIRECT_URL.trim();
  }

  if (typeof window !== 'undefined') {
    return window.location.origin;
  }

  throw new Error('Unable to determine the web auth redirect URL.');
}

function getAuthRedirectUrl(): string {
  return isWebPlatform() ? getWebRedirectUrl() : SUPABASE_REDIRECT_URL;
}

function shouldStripOAuthParams(params: URLSearchParams): boolean {
  return (
    params.has('code') ||
    params.has('access_token') ||
    params.has('refresh_token') ||
    params.has('error') ||
    params.has('error_description')
  );
}

function stripOAuthParamsFromWebUrl(url: string): void {
  if (!isWebPlatform() || typeof window === 'undefined') {
    return;
  }

  try {
    const parsed = new URL(url, window.location.origin);
    const queryParams = new URLSearchParams(parsed.search);
    const hashParams = new URLSearchParams(parsed.hash.startsWith('#') ? parsed.hash.slice(1) : parsed.hash);
    if (!shouldStripOAuthParams(queryParams) && !shouldStripOAuthParams(hashParams)) {
      return;
    }

    window.history.replaceState({}, document.title, parsed.pathname);
  } catch {
    // Ignore URL cleanup failures; auth session has already been applied.
  }
}

const sessionStorage: SupabaseSessionStorage = {
  async getItem(key) {
    if (isWebPlatform()) {
      return AsyncStorage.getItem(key);
    }
    try {
      return await SecureStore.getItemAsync(key, { keychainService: SECURE_STORE_SERVICE });
    } catch {
      return AsyncStorage.getItem(key);
    }
  },
  async removeItem(key) {
    if (isWebPlatform()) {
      await AsyncStorage.removeItem(key);
      return;
    }
    try {
      await SecureStore.deleteItemAsync(key, { keychainService: SECURE_STORE_SERVICE });
    } catch {
      await AsyncStorage.removeItem(key);
    }
  },
  async setItem(key, value) {
    if (isWebPlatform()) {
      await AsyncStorage.setItem(key, value);
      return;
    }
    try {
      await SecureStore.setItemAsync(key, value, { keychainService: SECURE_STORE_SERVICE });
    } catch {
      await AsyncStorage.setItem(key, value);
    }
  },
};

export function isSupabaseConfigured(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
}

export function getSupabaseClient(): SupabaseClient {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    throw new Error('Account service is not configured.');
  }

  if (!cachedClient) {
    const auth = isWebPlatform()
      ? {
          autoRefreshToken: true,
          detectSessionInUrl: true,
          persistSession: true,
          storageKey: SESSION_STORAGE_KEY,
        }
      : {
          autoRefreshToken: true,
          detectSessionInUrl: false,
          persistSession: true,
          storage: sessionStorage,
          storageKey: SESSION_STORAGE_KEY,
        };

    cachedClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth,
    });
  }

  return cachedClient;
}

export async function getSupabaseSession(): Promise<Session | null> {
  if (!isSupabaseConfigured()) {
    return null;
  }
  const client = getSupabaseClient();
  const { data, error } = await withTimeout(
    client.auth.getSession(),
    AUTH_TIMEOUT_MS,
    'Account session check timed out. Please try again.'
  );
  if (error) {
    throw error;
  }
  return data.session;
}

export async function getSupabaseAccessToken(): Promise<string | undefined> {
  const session = await getSupabaseSession();
  return session?.access_token;
}

function isDuplicateEmailSignUpResult(data: {
  session: Session | null;
  user?: {
    identities?: unknown;
  } | null;
}): boolean {
  if (data.session) {
    return false;
  }

  // Supabase can return a successful signUp response with an empty identities list
  // when the email is already registered and obfuscation is enabled.
  const identities = data.user?.identities;
  return Array.isArray(identities) && identities.length === 0;
}

export async function signUpWithEmailPassword(input: {
  email: string;
  password: string;
}): Promise<{ requiresEmailConfirmation: boolean; session: Session | null }> {
  const client = getSupabaseClient();
  const { data, error } = await client.auth.signUp({
    email: input.email.trim(),
    password: input.password,
    options: {
      emailRedirectTo: getAuthRedirectUrl(),
    },
  });
  if (error) {
    throw error;
  }
  if (isDuplicateEmailSignUpResult(data)) {
    throw new Error('An account already exists with this email.');
  }
  return {
    requiresEmailConfirmation: !data.session,
    session: data.session,
  };
}

export async function signInWithEmailPassword(input: {
  email: string;
  password: string;
}): Promise<{ session: Session | null }> {
  const client = getSupabaseClient();
  const { data, error } = await client.auth.signInWithPassword({
    email: input.email.trim(),
    password: input.password,
  });
  if (error) {
    throw error;
  }
  return {
    session: data.session,
  };
}

function parseOAuthParams(url: string): URLSearchParams {
  const queryIndex = url.indexOf('?');
  const hashIndex = url.indexOf('#');
  const query = queryIndex >= 0 ? url.slice(queryIndex + 1, hashIndex >= 0 ? hashIndex : undefined) : '';
  const hash = hashIndex >= 0 ? url.slice(hashIndex + 1) : '';
  const queryParams = new URLSearchParams(query);
  const hashParams = new URLSearchParams(hash);

  const merged = new URLSearchParams();
  queryParams.forEach((value, key) => merged.set(key, value));
  hashParams.forEach((value, key) => merged.set(key, value));
  return merged;
}

export async function signInWithGoogle(): Promise<void> {
  const client = getSupabaseClient();

  if (isWebPlatform()) {
    const redirectTo = getAuthRedirectUrl();
    const { data, error } = await withTimeout(
      client.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo,
          skipBrowserRedirect: true,
          queryParams: {
            prompt: 'select_account',
          },
        },
      }),
      AUTH_TIMEOUT_MS,
      'Google sign in timed out. Please try again.'
    );
    if (error) {
      throw error;
    }
    if (!data?.url) {
      throw new Error('Google sign in URL was not returned.');
    }
    if (typeof window === 'undefined') {
      throw new Error('Unable to open Google sign in URL.');
    }
    window.location.assign(data.url);
    return;
  }

  const { data, error } = await withTimeout(
    client.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: getAuthRedirectUrl(),
        skipBrowserRedirect: true,
        queryParams: {
          prompt: 'select_account',
        },
      },
    }),
    AUTH_TIMEOUT_MS,
    'Google sign in timed out. Please try again.'
  );

  if (error) {
    throw error;
  }

  if (!data?.url) {
    throw new Error('Google sign in URL was not returned.');
  }

  const canOpenUrl = await Linking.canOpenURL(data.url);
  if (!canOpenUrl) {
    throw new Error('Unable to open Google sign in URL.');
  }

  await Linking.openURL(data.url);
}

export async function completeAuthRedirectFromUrl(url: string): Promise<boolean> {
  if (!url || url.trim().length === 0) {
    return false;
  }

  const client = getSupabaseClient();
  const params = parseOAuthParams(url);
  const oauthError = params.get('error_description') ?? params.get('error');
  if (oauthError && oauthError.trim().length > 0) {
    throw new Error(oauthError.trim());
  }

  const code = params.get('code');
  if (code && code.trim().length > 0) {
    const { error } = await withTimeout(
      client.auth.exchangeCodeForSession(code.trim()),
      AUTH_TIMEOUT_MS,
      'Account authentication timed out. Please try again.'
    );
    if (error) {
      throw error;
    }
    stripOAuthParamsFromWebUrl(url);
    return true;
  }

  const accessToken = params.get('access_token');
  const refreshToken = params.get('refresh_token');
  if (accessToken && refreshToken) {
    const { error } = await withTimeout(
      client.auth.setSession({
        access_token: accessToken,
        refresh_token: refreshToken,
      }),
      AUTH_TIMEOUT_MS,
      'Account authentication timed out. Please try again.'
    );
    if (error) {
      throw error;
    }
    stripOAuthParamsFromWebUrl(url);
    return true;
  }

  return false;
}

export async function completeOAuthSignInFromUrl(url: string): Promise<boolean> {
  return completeAuthRedirectFromUrl(url);
}

export async function signOutSupabase(): Promise<void> {
  if (!isSupabaseConfigured()) {
    return;
  }
  const client = getSupabaseClient();
  await client.auth.signOut();
}

export async function deleteMyAccount(): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.functions.invoke('account-delete', {
    method: 'POST',
  });
  if (error) {
    throw error;
  }

  await client.auth.signOut().catch(() => undefined);
}

export async function updateAccountPassword(nextPassword: string): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.auth.updateUser({
    password: nextPassword,
  });
  if (error) {
    throw error;
  }
}

export function canSupabaseSessionChangePassword(session: Session | null): boolean {
  if (!session?.user) {
    return false;
  }

  const appMetadata = (session.user.app_metadata ?? {}) as {
    provider?: unknown;
    providers?: unknown;
  };

  const provider = normalizeProviderValue(appMetadata.provider);
  const providers = new Set<string>();
  if (provider) {
    providers.add(provider);
  }
  if (Array.isArray(appMetadata.providers)) {
    appMetadata.providers
      .map((value) => normalizeProviderValue(value))
      .filter((value) => value.length > 0)
      .forEach((value) => providers.add(value));
  }

  if (providers.has('email')) {
    return true;
  }
  if (providers.has('google')) {
    return false;
  }

  // Default to allowing password changes when provider metadata is unavailable.
  return true;
}

export function onSupabaseAuthStateChange(
  callback: (event: AuthChangeEvent, session: Session | null) => void
): () => void {
  const client = getSupabaseClient();
  const { data } = client.auth.onAuthStateChange(callback);
  return () => {
    data.subscription.unsubscribe();
  };
}
