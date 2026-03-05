import React from 'react';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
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

const SUPPORT_URL = (process.env.EXPO_PUBLIC_SUPPORT_URL ?? '').trim();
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

  const openSupportEmail = React.useCallback(async () => {
    if (!SUPPORT_EMAIL) {
      Alert.alert('Support email unavailable', 'Support email is not configured for this build.');
      return;
    }

    await openExternalUrl('Support email', `mailto:${SUPPORT_EMAIL}`);
  }, [openExternalUrl]);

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
              If you need help with billing, account access, sync issues, or privacy requests, use one of the support options below.
            </Text>

            <Pressable
              onPress={() => {
                void openExternalUrl('Support page', SUPPORT_URL);
              }}
              style={styles.actionButton}
            >
              <Text style={[styles.actionText, { fontFamily }]}>Open support page</Text>
            </Pressable>

            <Pressable
              onPress={() => {
                void openSupportEmail();
              }}
              style={styles.actionButton}
            >
              <Text style={[styles.actionText, { fontFamily }]}>Email support</Text>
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
