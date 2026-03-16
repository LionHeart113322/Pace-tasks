import React, { useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AUTH_EMAIL_MAX_LENGTH, AUTH_PASSWORD_MAX_LENGTH } from '../constants/inputLimits';
import { signInWithEmailPassword, signInWithGoogle, signUpWithEmailPassword } from '../services/supabase';
import { useAppStore } from '../store/AppStore';
import { fontWeightFamily, radii, spacing, type ThemeColors, useAppTheme } from '../theme/theme';

type AuthMode = 'sign-in' | 'create-account';

function parseAuthError(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    const lowered = error.message.toLowerCase();
    if (lowered.includes('invalid login credentials')) {
      return 'Incorrect email or password.';
    }
    if (lowered.includes('email not confirmed')) {
      return 'Confirm your email first. After you tap the link, the app will sign you in automatically.';
    }
    if (lowered.includes('already registered') || lowered.includes('already exists')) {
      return 'An account already exists with this email.';
    }
    return error.message.replace(/supabase/gi, 'account');
  }
  return 'Something went wrong. Please try again.';
}

export function AuthOnboardingScreen() {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { state } = useAppStore();
  const fontFamily = state.settings.typographyFontFamily;
  const [mode, setMode] = useState<AuthMode>('sign-in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingConfirmationEmail, setPendingConfirmationEmail] = useState<string | null>(null);

  const title =
    pendingConfirmationEmail ? 'Confirm your email' : mode === 'sign-in' ? 'Welcome back' : 'Create your account';
  const subtitle =
    pendingConfirmationEmail
      ? `We sent a confirmation link to ${pendingConfirmationEmail}. Open it on this device and you will be signed in automatically.`
      : mode === 'sign-in'
      ? 'Sign in once and stay connected on this device.'
      : 'Create your account once and we will keep you signed in.';

  const submit = async () => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password.trim()) {
      Alert.alert('Missing fields', 'Enter both email and password.');
      return;
    }

    setErrorMessage(null);
    setBusy(true);
    try {
      if (mode === 'sign-in') {
        await signInWithEmailPassword({ email: trimmedEmail, password });
      } else {
        const result = await signUpWithEmailPassword({ email: trimmedEmail, password });
        if (result.requiresEmailConfirmation) {
          setPendingConfirmationEmail(trimmedEmail);
          setPassword('');
        }
      }
    } catch (error) {
      setErrorMessage(parseAuthError(error));
    } finally {
      setBusy(false);
    }
  };

  const submitGoogle = async () => {
    setErrorMessage(null);
    setBusy(true);
    try {
      await signInWithGoogle();
    } catch (error) {
      setErrorMessage(parseAuthError(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.content}>
        <Text style={[styles.title, { fontFamily: fontWeightFamily(fontFamily, 'bold') }]}>{title}</Text>
        <Text style={[styles.subtitle, { fontFamily }]}>{subtitle}</Text>

        <View style={styles.formCard}>
          {pendingConfirmationEmail ? (
            <>
              <View style={styles.confirmationCard}>
                <Text style={[styles.confirmationTitle, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
                  Check your inbox
                </Text>
                <Text style={[styles.confirmationBody, { fontFamily }]}>
                  Tap the confirmation link we sent to {pendingConfirmationEmail}.
                </Text>
                <Text style={[styles.confirmationHint, { fontFamily }]}>
                  After you confirm, the app will open already signed in.
                </Text>
              </View>

              <Pressable
                onPress={() => {
                  setPendingConfirmationEmail(null);
                  setErrorMessage(null);
                }}
                disabled={busy}
                style={styles.secondaryButton}
              >
                <Text style={[styles.secondaryButtonText, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
                  Use a different email
                </Text>
              </Pressable>

              <Pressable
                onPress={() => {
                  setPendingConfirmationEmail(null);
                  setMode('sign-in');
                  setErrorMessage(null);
                }}
                disabled={busy}
                style={styles.switchModeButton}
              >
                <Text style={[styles.switchModeText, { fontFamily }]}>Back to sign in</Text>
              </Pressable>

              {errorMessage ? <Text style={[styles.errorText, { fontFamily }]}>{errorMessage}</Text> : null}
            </>
          ) : (
            <>
              <TextInput
                value={email}
                onChangeText={(value) => {
                  setEmail(value);
                  if (errorMessage) {
                    setErrorMessage(null);
                  }
                  if (pendingConfirmationEmail) {
                    setPendingConfirmationEmail(null);
                  }
                }}
                editable={!busy}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="Email"
                maxLength={AUTH_EMAIL_MAX_LENGTH}
                placeholderTextColor={colors.textSecondary}
                style={[styles.input, { fontFamily }]}
              />
              <TextInput
                value={password}
                onChangeText={(value) => {
                  setPassword(value);
                  if (errorMessage) {
                    setErrorMessage(null);
                  }
                }}
                editable={!busy}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="Password"
                maxLength={AUTH_PASSWORD_MAX_LENGTH}
                placeholderTextColor={colors.textSecondary}
                style={[styles.input, { fontFamily }]}
              />

              <Pressable onPress={() => void submit()} disabled={busy} style={styles.primaryButton}>
                <Text style={[styles.primaryButtonText, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
                  {busy ? 'Please wait...' : mode === 'sign-in' ? 'Sign in' : 'Create account'}
                </Text>
              </Pressable>

              <Pressable onPress={() => void submitGoogle()} disabled={busy} style={styles.secondaryButton}>
                <Text style={[styles.secondaryButtonText, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
                  Continue with Google
                </Text>
              </Pressable>

              {errorMessage ? <Text style={[styles.errorText, { fontFamily }]}>{errorMessage}</Text> : null}
            </>
          )}
        </View>

        {pendingConfirmationEmail ? null : (
          <Pressable
            onPress={() => {
              setMode((previous) => (previous === 'sign-in' ? 'create-account' : 'sign-in'));
              setErrorMessage(null);
              setPendingConfirmationEmail(null);
            }}
            disabled={busy}
            style={styles.switchModeButton}
          >
            <Text style={[styles.switchModeText, { fontFamily }]}>
              {mode === 'sign-in' ? 'Need an account? Create one' : 'Already have an account? Sign in'}
            </Text>
          </Pressable>
        )}
      </View>
    </SafeAreaView>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    safeArea: {
      flex: 1,
      backgroundColor: colors.background,
    },
    content: {
      flex: 1,
      justifyContent: 'center',
      paddingHorizontal: spacing.lg,
      gap: spacing.sm,
    },
    title: {
      color: colors.textPrimary,
      fontSize: 34,
      textAlign: 'center',
    },
    subtitle: {
      color: colors.textSecondary,
      fontSize: 14,
      textAlign: 'center',
      marginBottom: spacing.sm,
    },
    formCard: {
      backgroundColor: colors.surface,
      borderWidth: 1.2,
      borderColor: colors.border,
      borderRadius: radii.card,
      padding: spacing.md,
      gap: spacing.sm,
    },
    input: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radii.input,
      backgroundColor: colors.surfaceSoft,
      color: colors.textPrimary,
      paddingHorizontal: spacing.sm,
      paddingVertical: 11,
      fontSize: 15,
    },
    primaryButton: {
      borderRadius: radii.input,
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 44,
      marginTop: 2,
    },
    primaryButtonText: {
      color: colors.textOnAccent,
      fontSize: 15,
    },
    secondaryButton: {
      borderRadius: radii.input,
      backgroundColor: colors.surfaceSoft,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 44,
    },
    secondaryButtonText: {
      color: colors.textPrimary,
      fontSize: 15,
    },
    confirmationCard: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radii.input,
      backgroundColor: colors.surfaceSoft,
      padding: spacing.sm,
      gap: spacing.xs,
    },
    confirmationTitle: {
      color: colors.textPrimary,
      fontSize: 16,
      textAlign: 'center',
    },
    confirmationBody: {
      color: colors.textPrimary,
      fontSize: 14,
      textAlign: 'center',
      lineHeight: 20,
    },
    confirmationHint: {
      color: colors.textSecondary,
      fontSize: 13,
      textAlign: 'center',
      lineHeight: 18,
    },
    switchModeButton: {
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 40,
    },
    switchModeText: {
      color: colors.accent,
      fontSize: 14,
    },
    errorText: {
      color: colors.danger,
      fontSize: 13,
      textAlign: 'center',
      marginTop: 2,
    },
  });
}
