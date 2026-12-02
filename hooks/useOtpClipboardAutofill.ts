import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import * as Clipboard from 'expo-clipboard';

// Android only lets an app read the clipboard once its window has focus,
// which can land a moment after AppState reports 'active'.
const READ_DELAY_MS = 250;

/**
 * Returns the code if the clipboard holds just an OTP of the given length
 * ("482913", "482 913", "482-913"), otherwise null. Longer text is ignored
 * so we never pull a random number out of something the user copied.
 */
export function extractOtp(text: string | null | undefined, length: number): string | null {
  if (!text) return null;
  const compact = text.trim().replace(/[\s-]/g, '');
  return new RegExp(`^\\d{${length}}$`).test(compact) ? compact : null;
}

/**
 * Android has no way to read OTPs from email, but Gmail shows a "Copy code"
 * button on verification emails. While `enabled`, each time the user comes
 * back to the app we check the clipboard and hand a fresh code to `onCode`.
 *
 * Whatever is on the clipboard when the code entry opens is treated as stale
 * (e.g. an earlier code), as is a code we've already handed over, so a
 * rejected code isn't filled again on the next return.
 *
 * iOS is skipped: reading the clipboard there shows the "Allow Paste" prompt,
 * and the keyboard's "From Mail" suggestion already covers it.
 */
export function useOtpClipboardAutofill(
  enabled: boolean,
  length: number,
  onCode: (code: string) => void,
) {
  const onCodeRef = useRef(onCode);
  onCodeRef.current = onCode;

  useEffect(() => {
    if (!enabled || Platform.OS !== 'android') return;

    let cancelled = false;
    let ignored: string | null = null;
    let timeout: ReturnType<typeof setTimeout> | undefined;

    const read = async () => {
      try {
        return extractOtp(await Clipboard.getStringAsync(), length);
      } catch {
        return null;
      }
    };

    // Snapshot what's already there so an old code isn't filled in.
    read().then((code) => {
      ignored = code;
    });

    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      clearTimeout(timeout);
      timeout = setTimeout(async () => {
        const code = await read();
        if (cancelled || !code || code === ignored) return;
        ignored = code;
        onCodeRef.current(code);
      }, READ_DELAY_MS);
    });

    return () => {
      cancelled = true;
      clearTimeout(timeout);
      sub.remove();
    };
  }, [enabled, length]);
}
