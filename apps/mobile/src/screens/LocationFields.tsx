import type { LocationInput } from '@plaaka/validation';
import * as Location from 'expo-location';
import { useState } from 'react';
import { View } from 'react-native';
import { announce } from '@/lib/announce';
import { Body, Button, Field, styles } from '@/ui/primitives';

/** Optional home location: device location (rounded to ~1 km on the server) or a city / ZIP / postal code. */
export function LocationFields({ value, onChange, errors = {} }: { value: LocationInput | null; onChange: (v: LocationInput | null) => void; errors?: Record<string, string> }) {
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  async function useCurrent() {
    setBusy(true);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        const msg = 'Location permission wasn’t granted. You can type a city or ZIP/postal code instead.';
        setStatus(msg);
        announce(msg);
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low });
      onChange({ ...value, label: value?.label ?? 'Current location', coords: { lat: pos.coords.latitude, lng: pos.coords.longitude } });
      const msg = 'Location added. We only keep an approximate area.';
      setStatus(msg);
      announce(msg);
    } catch {
      setStatus('We couldn’t get your location. You can type a city or ZIP/postal code instead.');
    } finally {
      setBusy(false);
    }
  }

  const update = (patch: Partial<LocationInput>) => {
    const next = { ...value, ...patch };
    onChange(next.label || next.postalCode || next.coords ? next : null);
  };

  return (
    <View style={{ gap: 12 }}>
      <Button variant="secondary" label="Use my current location" onPress={useCurrent} busy={busy} />
      {status ? <Body muted>{status}</Body> : null}
      <Field label="City" optional value={value?.label ?? ''} onChangeText={(t) => update({ label: t || undefined })} autoComplete="postal-address-locality" textContentType="addressCity" error={errors['location.label']} />
      <Field
        label="ZIP or postal code"
        optional
        value={value?.postalCode ?? ''}
        onChangeText={(t) => update({ postalCode: t || undefined })}
        autoCapitalize="characters"
        autoComplete="postal-code"
        textContentType="postalCode"
        error={errors['location.postalCode']}
      />
      <View style={styles.row} />
    </View>
  );
}
