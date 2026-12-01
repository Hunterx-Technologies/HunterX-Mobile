import { Easing } from 'react-native-reanimated';

/**
 * The tour's one motion: the spotlight, the card and the page scroll under
 * them all use it, so they move in step and land on the same frame.
 */
export const TOUR_MOVE = { duration: 380, easing: Easing.bezier(0.22, 1, 0.36, 1) };
