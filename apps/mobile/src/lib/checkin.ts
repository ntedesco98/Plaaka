import type { CheckinResponse, LocationFix, PresenceResponse } from '@plaaka/validation';
import * as Location from 'expo-location';
import { Platform } from 'react-native';
import { api } from './api';
import { announce } from './announce';
import { currentStorefront } from './webCheckout';

/** How often to re-verify while the app is open on a show screen (build prompt §8). */
export const PRESENCE_INTERVAL_MS = 3 * 60_000;

/**
 * A fresh, high-accuracy fix. Android tells us when a mock-location provider produced it;
 * the server rejects those (build prompt §8). Nothing is kept on the device.
 */
export async function currentFix(): Promise<LocationFix | { error: string }> {
  const perm = await Location.requestForegroundPermissionsAsync();
  if (perm.status !== 'granted') return { error: 'Plaaka needs your location to check you in. Allow location access in Settings.' };
  const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Highest });
  return {
    lat: pos.coords.latitude,
    lng: pos.coords.longitude,
    accuracyM: pos.coords.accuracy ?? 9999,
    fixAt: new Date(pos.timestamp).toISOString(),
    mocked: !!pos.mocked,
    platform: Platform.OS === 'ios' ? 'ios' : 'android',
    // Decides which purchase options the server may offer (ADR 0002).
    ...(currentStorefront() ? { storefront: currentStorefront()! } : {}),
  };
}

/** Spoken outcome of a check-in (build prompt §12). */
export function describeCheckin(r: CheckinResponse, showName: string): string {
  if (r.status === 'checked_in') return `You’re checked in to ${showName}.${r.charged ? ' Your show pass is paid.' : ''}`;
  if (r.status === 'payment_required') return r.failureCode ? 'Your saved card was declined. Unlock the show to continue.' : `You’re at ${showName}. Unlock the show to see everyone’s cards.`;
  return r.distanceM ? `${r.message} You’re about ${Math.round(r.distanceM)} meters from the show area.` : r.message;
}

export async function checkIn(showId: string, showName: string): Promise<CheckinResponse | { status: 'error'; message: string }> {
  const fix = await currentFix();
  if ('error' in fix) {
    announce(fix.error);
    return { status: 'error', message: fix.error };
  }
  const r = await api.checkIn(showId, fix);
  announce(describeCheckin(r, showName));
  return r;
}

/**
 * Tracks zone presence while the app is open and announces changes:
 * "You've left the show zone — messaging is paused" / "You're back in the show zone".
 */
export class PresenceWatcher {
  private timer: ReturnType<typeof setInterval> | null = null;
  private last: boolean | null = null;
  constructor(
    private readonly showId: string,
    private readonly onUpdate: (p: PresenceResponse) => void,
    private readonly fixFn: () => Promise<LocationFix | { error: string }> = currentFix,
    private readonly send: (showId: string, fix: LocationFix) => Promise<PresenceResponse> = (id, f) => api.presence(id, f),
  ) {}

  start(intervalMs = PRESENCE_INTERVAL_MS) {
    this.stop();
    void this.tick();
    this.timer = setInterval(() => void this.tick(), intervalMs);
  }
  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async tick() {
    const fix = await this.fixFn();
    if ('error' in fix) return;
    const p = await this.send(this.showId, fix);
    if (this.last === true && !p.inZone) announce('You’ve left the show zone. Messaging is paused.');
    if (this.last === false && p.inZone) announce('You’re back in the show zone. Messaging is on.');
    this.last = p.inZone;
    this.onUpdate(p);
  }
}
