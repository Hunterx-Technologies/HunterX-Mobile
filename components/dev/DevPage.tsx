import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Redirect, router } from 'expo-router';

import { Screen } from '@/components/common/Screen';
import { DEV_TOOLS_ENABLED } from '@/config/devTools';
import { fontFamilies } from '@/theme/typography';

export function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/(tabs)/profile');
}

/** Page header used by the developer screens. */
export function DevHeader({ title, right }: { title: string; right?: React.ReactNode }) {
  return (
    <View style={styles.header}>
      <TouchableOpacity style={styles.backBtn} onPress={goBack} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel="Back">
        <Ionicons name="chevron-back" size={24} color="#FFFFFF" />
      </TouchableOpacity>
      <Text style={styles.headerTitle} numberOfLines={1}>
        {title}
      </Text>
      <View style={styles.headerRight}>{right}</View>
    </View>
  );
}

/** A full developer list page. Redirects home when dev tools are disabled. */
export function DevListPage({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  if (!DEV_TOOLS_ENABLED) return <Redirect href="/" />;
  return (
    <Screen style={styles.screen}>
      <DevHeader title={title} />
      <ScrollView contentContainerStyle={styles.content}>
        {!!subtitle && <Text style={styles.subtitle}>{subtitle}</Text>}
        <View style={styles.card}>{children}</View>
      </ScrollView>
    </Screen>
  );
}

export function DevRow({
  icon,
  title,
  subtitle,
  onPress,
  isLast,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  title: string;
  subtitle?: string;
  onPress: () => void;
  isLast?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.row, !isLast && styles.rowBorder, pressed && styles.rowPressed]}
    >
      <View style={styles.rowIcon}>
        <Ionicons name={icon} size={18} color="#FE5B01" />
      </View>
      <View style={styles.rowText}>
        <Text style={styles.rowTitle}>{title}</Text>
        {!!subtitle && <Text style={styles.rowSubtitle}>{subtitle}</Text>}
      </View>
      <Ionicons name="chevron-forward" size={18} color="#71717A" />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#020203',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    height: 52,
  },
  backBtn: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    flex: 1,
    textAlign: 'center',
    fontFamily: fontFamilies.bold,
    fontSize: 16.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  headerRight: {
    width: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    padding: 16,
    gap: 12,
  },
  subtitle: {
    fontFamily: fontFamilies.regular,
    fontSize: 13,
    lineHeight: 19,
    color: '#8D98A3',
  },
  card: {
    backgroundColor: '#0D1114',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#1C232A',
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  rowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: '#1C232A',
  },
  rowPressed: {
    backgroundColor: '#18090A',
  },
  rowIcon: {
    width: 34,
    height: 34,
    borderRadius: 9,
    backgroundColor: 'rgba(254, 91, 1, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  rowTitle: {
    fontFamily: fontFamilies.semiBold,
    fontSize: 15,
    color: '#F4F5F6',
  },
  rowSubtitle: {
    fontFamily: fontFamilies.regular,
    fontSize: 12.5,
    color: '#8D98A3',
  },
});
