'use client';

import { useState } from 'react';
import type { LocationInput } from '@plaaka/validation';
import { Field } from '@/components/forms/Field';

/**
 * Optional location (build prompt §3): subtle, never blocking. Offers the browser's
 * current location (rounded to ~1 km on the server) or a typed city / ZIP / postal code.
 */
export function LocationPicker({
  value,
  onChange,
  errors = {},
}: {
  value: LocationInput | null;
  onChange: (v: LocationInput | null) => void;
  errors?: Record<string, string>;
}) {
  const [status, setStatus] = useState<string>('');
  const [busy, setBusy] = useState(false);

  function useCurrentLocation() {
    if (!('geolocation' in navigator)) {
      setStatus('Your browser can’t share your location. Enter a city or ZIP/postal code instead.');
      return;
    }
    setBusy(true);
    setStatus('Finding your location…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setBusy(false);
        onChange({ ...value, label: value?.label ?? 'Current location', coords: { lat: pos.coords.latitude, lng: pos.coords.longitude } });
        setStatus('Location added. We only keep an approximate area.');
      },
      () => {
        setBusy(false);
        setStatus('We couldn’t get your location. You can type a city or ZIP/postal code instead.');
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 600_000 },
    );
  }

  return (
    <div className="stack-sm">
      <button type="button" className="button secondary" onClick={useCurrentLocation} disabled={busy}>
        Use my current location
      </button>
      <p role="status" className="hint">
        {status}
      </p>
      <Field
        name="location.label"
        label="City"
        optional
        autoComplete="address-level2"
        value={value?.label ?? ''}
        error={errors['location.label']}
        onChange={(e) => {
          const label = e.target.value;
          onChange(label || value?.postalCode || value?.coords ? { ...value, label: label || undefined } : null);
        }}
      />
      <Field
        name="location.postalCode"
        label="ZIP or postal code"
        optional
        autoComplete="postal-code"
        value={value?.postalCode ?? ''}
        error={errors['location.postalCode']}
        onChange={(e) => {
          const postalCode = e.target.value;
          onChange(postalCode || value?.label || value?.coords ? { ...value, postalCode: postalCode || undefined } : null);
        }}
      />
    </div>
  );
}
