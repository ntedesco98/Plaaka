import * as Speech from 'expo-speech';
import { AccessibilityInfo } from 'react-native';

/**
 * Speaks capture guidance (build prompt §4, §12).
 * - With VoiceOver/TalkBack on, guidance goes through the screen reader so it doesn't talk over it.
 * - Without a screen reader (e.g. low-vision users), it uses text-to-speech when spoken guidance is on.
 */
export async function speakGuidance(message: string, opts: { spokenGuidance: boolean; interrupt?: boolean }): Promise<void> {
  const screenReader = await AccessibilityInfo.isScreenReaderEnabled();
  if (screenReader) {
    AccessibilityInfo.announceForAccessibility(message);
    return;
  }
  if (!opts.spokenGuidance) return;
  if (opts.interrupt) await Speech.stop();
  Speech.speak(message, { rate: 1.05 });
}
