import React, { useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { ChevronLeftIcon } from 'react-native-heroicons/outline';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LEGAL_DOCUMENTS } from '../constants/legalDocuments';
import type { RootStackParamList } from '../navigation/types';
import { fontWeightFamily, spacing, type ThemeColors, useAppTheme } from '../theme/theme';

type LegalDocumentRoute = RouteProp<RootStackParamList, 'LegalDocument'>;
type RootNavigation = NativeStackNavigationProp<RootStackParamList>;

const SUPPORT_EMAIL = (process.env.EXPO_PUBLIC_SUPPORT_EMAIL ?? '').trim();
const PRIVACY_POLICY_URL = (process.env.EXPO_PUBLIC_PRIVACY_POLICY_URL ?? '').trim();
const TERMS_URL = (process.env.EXPO_PUBLIC_TERMS_URL ?? '').trim();

function getErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return 'Unexpected error. Please try again.';
}

export function LegalDocumentScreen() {
  const route = useRoute<LegalDocumentRoute>();
  const navigation = useNavigation<RootNavigation>();
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const fontFamily = 'Nunito_500Medium';
  const [supportMessage, setSupportMessage] = useState('');
  const [supportBusy, setSupportBusy] = useState(false);

  const openExternalUrl = React.useCallback(async (label: string, url: string) => {
    if (!url) {
      Alert.alert('Link unavailable', `${label} is not configured for this build.`);
      return;
    }

    try {
      const canOpen = await Linking.canOpenURL(url);
      if (!canOpen) {
        Alert.alert('Could not open link', `${label} is invalid or unsupported on this device.`);
        return;
      }
      await Linking.openURL(url);
    } catch (error) {
      Alert.alert('Could not open link', getErrorMessage(error));
    }
  }, []);

  const sendSupportEmail = async () => {
    if (!supportMessage.trim()) {
      Alert.alert('Support message required', 'Please describe what you need help with before sending.');
      return;
    }

    setSupportBusy(true);
    if (!SUPPORT_EMAIL) {
      Alert.alert('Support email unavailable', 'Support email is not configured for this build.');
      setSupportBusy(false);
      return;
    }

    try {
      const subject = 'Pace support request';
      const body = [
        'Hi support team,',
        '',
        supportMessage.trim(),
      ].join('\n');
      const mailtoUrl = `mailto:${encodeURIComponent(SUPPORT_EMAIL)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
      const canOpen = await Linking.canOpenURL(mailtoUrl);
      if (!canOpen) {
        Alert.alert('Could not open email', 'No email app is configured on this device.');
        return;
      }
      await Linking.openURL(mailtoUrl);
      setSupportMessage('');
    } catch (error) {
      Alert.alert('Could not open support email', getErrorMessage(error));
    } finally {
      setSupportBusy(false);
    }
  };

  if (route.params.type === 'support') {
    return (
      <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.headerRow}>
            <Pressable onPress={() => navigation.goBack()} style={styles.backButton}>
              <ChevronLeftIcon color={colors.textPrimary} size={22} strokeWidth={2.4} />
            </Pressable>
            <Text style={[styles.header, { fontFamily: fontWeightFamily(fontFamily, 'bold') }]}>Support</Text>
            <View style={styles.headerSpacer} />
          </View>

          <View style={styles.card}>
            <Text style={[styles.paragraph, { fontFamily }]}>
              If you need help with billing, account access, sync issues, or privacy requests, send us the details below.
            </Text>
            <TextInput
              value={supportMessage}
              onChangeText={setSupportMessage}
              multiline
              numberOfLines={5}
              textAlignVertical="top"
              autoCapitalize="sentences"
              placeholder="Describe your issue..."
              placeholderTextColor={colors.textSecondary}
              style={[styles.supportMessageInput, { fontFamily }]}
            />

            <Pressable
              onPress={() => {
                void sendSupportEmail();
              }}
              style={[styles.actionButton, styles.supportAction, supportBusy && styles.supportActionDisabled]}
              disabled={supportBusy}
            >
              <Text style={[styles.supportActionText, { fontFamily }]}>{supportBusy ? 'Preparing email...' : 'Email support'}</Text>
            </Pressable>

            {SUPPORT_EMAIL ? (
              <Text style={[styles.metaText, { fontFamily }]}>Support email: {SUPPORT_EMAIL}</Text>
            ) : null}
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  const document = LEGAL_DOCUMENTS[route.params.type];
  const webUrl = route.params.type === 'privacy' ? PRIVACY_POLICY_URL : TERMS_URL;

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.headerRow}>
          <Pressable onPress={() => navigation.goBack()} style={styles.backButton}>
            <ChevronLeftIcon color={colors.textPrimary} size={22} strokeWidth={2.4} />
          </Pressable>
          <Text style={[styles.header, { fontFamily: fontWeightFamily(fontFamily, 'bold') }]}>{document.title}</Text>
          <View style={styles.headerSpacer} />
        </View>

        <View style={styles.card}>
          <Text style={[styles.metaText, { fontFamily }]}>Last updated: {document.updatedAt}</Text>

          {document.sections.map((section) => (
            <View key={section.heading} style={styles.section}>
              <Text style={[styles.sectionHeading, { fontFamily: fontWeightFamily(fontFamily, 'semiBold') }]}>
                {section.heading}
              </Text>
              {section.paragraphs.map((paragraph) => (
                <Text key={paragraph} style={[styles.paragraph, { fontFamily }]}>
                  {paragraph}
                </Text>
              ))}
            </View>
          ))}

          <Pressable
            onPress={() => {
              void openExternalUrl(`${document.title} web version`, webUrl);
            }}
            style={styles.actionButton}
          >
            <Text style={[styles.actionText, { fontFamily }]}>Open web version</Text>
          </Pressable>
        </View>
      </ScrollView>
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
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.xl,
      gap: spacing.lg,
    },
    headerRow: {
      marginTop: spacing.md,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    backButton: {
      width: 36,
      height: 36,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface,
    },
    header: {
      fontSize: 20,
      color: colors.textPrimary,
    },
    headerSpacer: {
      width: 36,
      height: 36,
    },
    card: {
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      borderRadius: 16,
      padding: spacing.lg,
      gap: spacing.md,
    },
    section: {
      gap: spacing.xs,
    },
    sectionHeading: {
      fontSize: 16,
      color: colors.textPrimary,
    },
    paragraph: {
      fontSize: 14,
      lineHeight: 22,
      color: colors.textSecondary,
    },
    metaText: {
      fontSize: 13,
      color: colors.textSecondary,
    },
    supportMessageInput: {
      marginBottom: spacing.sm,
      minHeight: 120,
      backgroundColor: colors.surfaceSoft,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
      color: colors.textPrimary,
      fontSize: 14,
      padding: spacing.md,
      textAlignVertical: 'top',
    },
    supportAction: {
      borderWidth: 1.2,
      borderColor: colors.accent,
      backgroundColor: colors.accent,
    },
    supportActionText: {
      color: colors.textOnAccent,
      fontSize: 14,
      textAlign: 'center',
    },
    supportActionDisabled: {
      opacity: 0.75,
    },
    actionButton: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.md,
      backgroundColor: colors.surface,
    },
    actionText: {
      color: colors.textPrimary,
      fontSize: 14,
    },
  });
}
