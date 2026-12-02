import { useCallback, useEffect, useState, type RefObject } from 'react';
import type { ScrollView } from 'react-native';
import {
  cancelAnimation,
  scrollTo,
  useAnimatedReaction,
  useAnimatedRef,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { makeTutorialScroller, setTutorialScroller, type TutorialScrollScreen } from '@/store/useTutorialStore';
import { TOUR_MOVE } from './tutorialMotion';

/**
 * Lets the app tour scroll a screen's ScrollView. The scroll is driven frame
 * by frame on the UI thread with the same timing as the spotlight, so the
 * section and the hole around it move together and land together. A native
 * animated scroll runs on its own curve (and its own duration on Android),
 * which left the target sliding inside the hole and then needing a nudge:
 * the "stutter" on small phones, where most Home steps have to scroll.
 *
 * Wire `ref` to the ScrollView (it also fills `scrollRef`), and `tour`'s
 * `onContentSizeChange` / `onLayout`, and set `tour.metrics.y` in onScroll.
 */
export function useTutorialScroll(screen: TutorialScrollScreen, scrollRef: RefObject<ScrollView | null>) {
  const animatedRef = useAnimatedRef<ScrollView>();
  const offset = useSharedValue(-1);

  useAnimatedReaction(
    () => offset.value,
    (y, prev) => {
      if (y >= 0 && y !== prev) scrollTo(animatedRef, 0, y, false);
    }
  );

  const [tour] = useState(() =>
    makeTutorialScroller((to, from) => {
      cancelAnimation(offset);
      offset.value = from;
      offset.value = withTiming(to, TOUR_MOVE);
    })
  );
  useEffect(() => setTutorialScroller(screen, tour.scroller), [screen, tour]);

  const ref = useCallback(
    (node: ScrollView | null) => {
      scrollRef.current = node;
      if (node) animatedRef(node);
    },
    [scrollRef, animatedRef]
  );

  return { ref, tour };
}
