// Developer Options (Animation Lab etc.) are for dev builds and internal test
// builds only — never production. Test builds opt in with
// EXPO_PUBLIC_DEV_TOOLS=true; the existing `apk-local` profile's
// EXPO_PUBLIC_PUSH_DEBUG flag also counts as an internal test build.
export const DEV_TOOLS_ENABLED =
  __DEV__ ||
  process.env.EXPO_PUBLIC_DEV_TOOLS === 'true' ||
  process.env.EXPO_PUBLIC_PUSH_DEBUG === 'true';
