import { AccessibilityInfo } from 'react-native';

/**
 * Spoken announcements for important state changes (build prompt §12), e.g.
 * "You're checked in to Dallas Card Show" or "You've left the show zone — messaging is paused".
 */
export function announce(message: string): void {
  AccessibilityInfo.announceForAccessibility(message);
}
