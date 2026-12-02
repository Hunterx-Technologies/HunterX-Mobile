import React, { useCallback, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  TouchableOpacity,
  Alert,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { useShallow } from 'zustand/react/shallow';

import { fontFamilies } from '@/theme/typography';
import { useMetricsStore } from '@/store/useMetricsStore';
import { MountainHeaderGraphic } from './MountainHeaderGraphic';
import { HealthConnectionBanner } from './HealthConnectionBanner';
import { TimeRangeSelector } from './TimeRangeSelector';
import { StepsHeroCard } from './StepsHeroCard';
import { MetricGridCard } from './MetricGridCard';
import { WeeklyActivityChart } from './WeeklyActivityChart';
import { useScrollToTopOnFocus } from '@/hooks/useScrollToTopOnFocus';

interface MetricsDashboardViewProps {
  onBack?: () => void;
  showBackButton?: boolean;
}

export function MetricsDashboardView({
  onBack,
  showBackButton = true,
}: MetricsDashboardViewProps) {
  const pageScrollRef = useRef<ScrollView>(null);
  useScrollToTopOnFocus(pageScrollRef);
  const insets = useSafeAreaInsets();
  const {
    timeRange,
    availableRanges,
    setTimeRange,
    datasets,
    connectedProvider,
    disconnectProvider,
    syncNow,
  } = useMetricsStore(
    useShallow((state) => ({
      timeRange: state.timeRange,
      availableRanges: state.availableRanges,
      setTimeRange: state.setTimeRange,
      datasets: state.datasets,
      connectedProvider: state.connectedProvider,
      disconnectProvider: state.disconnectProvider,
      syncNow: state.syncNow,
    }))
  );

  // Re-read from the phone's health store whenever this screen gains focus —
  // including the first mount — so switching back from another tab always
  // shows the latest numbers for the selected period.
  useFocusEffect(
    useCallback(() => {
      syncNow();
    // connectedProvider isn't read inside, but it's listed on purpose: connecting
    // or switching provider while this screen is open syncs again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [connectedProvider, syncNow])
  );

  // App-foreground refresh (leave HunterX, walk around, reopen) is handled
  // globally in app/_layout.tsx so it fires even if this screen was never
  // mounted yet this session — no need to duplicate an AppState listener here.

  const currentData = datasets[timeRange] || datasets.Today;

  const handleBannerPress = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    Alert.alert(
      'Health Integration',
      connectedProvider === 'apple_health'
        ? 'HunterX reads your activity from Apple Health on this phone. It isn\'t uploaded anywhere.'
        : 'HunterX reads your activity from Health Connect on this phone. It isn\'t uploaded anywhere.',
      [
        { text: 'Refresh', onPress: () => syncNow() },
        {
          text: 'Change Connection',
          // Disconnecting flips the Metrics tab to ConnectHealthView in
          // place, so the user picks a provider again. Don't also go back:
          // that navigated away to Home.
          onPress: () => disconnectProvider(),
        },
        { text: 'Close', style: 'cancel' },
      ]
    );
  };

  return (
    <View style={styles.container}>
      {/* Mountain & Eclipse Header Backdrop */}
      <MountainHeaderGraphic height={180} />

      {/* Top Header Bar */}
      <View
        style={[
          styles.headerBar,
          {
            paddingTop: Math.max(insets.top, 16),
          },
        ]}
      >
        {showBackButton && onBack ? (
          <TouchableOpacity
            style={styles.backBtn}
            onPress={onBack}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            activeOpacity={0.7}
          >
            <Ionicons name="chevron-back" size={24} color="#FFFFFF" />
          </TouchableOpacity>
        ) : null}
      </View>

      <ScrollView
        ref={pageScrollRef}
        bounces={false}
        overScrollMode="never"
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: insets.bottom + 24 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Title Section */}
        <View style={styles.titleSection}>
          <Text style={styles.pageTitle}>Metrics</Text>
          <Text style={styles.pageSubtitle}>Your real progress. A healthier you.</Text>
        </View>

        {/* Health Connection Status Banner */}
        <HealthConnectionBanner onPress={handleBannerPress} />

        {/* Time Range Filter (Today, Week, Month, Year) */}
        <TimeRangeSelector
          selected={timeRange}
          onSelect={setTimeRange}
          availableRanges={availableRanges}
        />

        {/* Steps Hero Card */}
        <StepsHeroCard
          currentSteps={currentData.steps.current}
          targetSteps={currentData.steps.target}
          percentage={currentData.steps.percentage}
        />

        {/* 2x3 Metrics Grid */}
        <View style={styles.gridContainer}>
          {/* Row 1: Calories & Distance */}
          <View style={styles.gridRow}>
            <MetricGridCard
              type="calories"
              title="Calories"
              value={currentData.calories.value}
              unit={currentData.calories.unit}
              trend={currentData.calories.trend}
              trendDirection={currentData.calories.trendDirection}
            />
            <View style={styles.gridGap} />
            <MetricGridCard
              type="distance"
              title="Distance"
              value={currentData.distance.value}
              unit={currentData.distance.unit}
              trend={currentData.distance.trend}
              trendDirection={currentData.distance.trendDirection}
            />
          </View>

          {/* Row 2: Active Minutes & Heart Rate */}
          <View style={styles.gridRow}>
            <MetricGridCard
              type="activeMinutes"
              title="Active Minutes"
              value={currentData.activeMinutes.value}
              unit={currentData.activeMinutes.unit}
              trend={currentData.activeMinutes.trend}
              trendDirection={currentData.activeMinutes.trendDirection}
            />
            <View style={styles.gridGap} />
            <MetricGridCard
              type="heartRate"
              title="Heart Rate"
              value={currentData.heartRate.value}
              unit={currentData.heartRate.unit}
              trend={currentData.heartRate.trend}
              trendDirection={currentData.heartRate.trendDirection}
            />
          </View>

          {/* Row 3: Sleep & Workouts */}
          <View style={styles.gridRow}>
            <MetricGridCard
              type="sleep"
              title="Sleep"
              value={currentData.sleep.value}
              unit={currentData.sleep.unit}
              trend={currentData.sleep.trend}
              trendDirection={currentData.sleep.trendDirection}
            />
            <View style={styles.gridGap} />
            <MetricGridCard
              type="workouts"
              title="Workouts"
              value={currentData.workouts.value}
              unit={currentData.workouts.unit}
              trend={currentData.workouts.trend}
              trendDirection={currentData.workouts.trendDirection}
            />
          </View>
        </View>

        {/* Weekly Activity Bar Chart */}
        <WeeklyActivityChart
          title={timeRange === 'Month' ? 'Monthly Activity' : timeRange === 'Year' ? 'Yearly Activity' : 'Weekly Activity'}
          period={timeRange === 'Month' ? 'month' : timeRange === 'Year' ? 'year' : 'week'}
          loaded={currentData.weeklyActivity.loaded}
          periodStart={currentData.weeklyActivity.periodStart}
          firstDataDate={currentData.weeklyActivity.firstDataDate}
          healthAppName={connectedProvider === 'apple_health' ? 'Apple Health' : 'Health Connect'}
          avgSteps={currentData.weeklyActivity.avgSteps}
          days={currentData.weeklyActivity.days}
        />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#050608',
  },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingBottom: 10,
    zIndex: 10,
  },
  backBtn: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 8,
  },
  titleSection: {
    marginBottom: 16,
    marginTop: 4,
  },
  pageTitle: {
    fontFamily: fontFamilies.bold,
    fontSize: 30,
    color: '#FFFFFF',
    letterSpacing: -0.5,
    marginBottom: 4,
  },
  pageSubtitle: {
    fontFamily: fontFamilies.regular,
    fontSize: 14,
    color: '#8A8F9E',
  },
  gridContainer: {
    marginBottom: 6,
  },
  gridRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
  },
  gridGap: {
    width: 14,
  },
});
