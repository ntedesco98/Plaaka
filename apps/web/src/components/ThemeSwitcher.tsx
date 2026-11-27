'use client';

import { useId, useState } from 'react';
import type { ThemePreference } from '@plaaka/types';
import { api } from '@/lib/api';
import { applyTheme } from '@/lib/theme';

const OPTIONS: Array<{ value: ThemePreference; label: string }> = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

export function ThemeSwitcher({ initial }: { initial: ThemePreference }) {
  const [pref, setPref] = useState<ThemePreference>(initial);
  const name = useId();
  return (
    <fieldset className="theme-switcher">
      <legend>Theme</legend>
      {OPTIONS.map((o) => (
        <label key={o.value} className="theme-option">
          <input
            type="radio"
            name={name}
            value={o.value}
            checked={pref === o.value}
            onChange={() => {
              setPref(o.value);
              applyTheme(o.value);
              // Saved to the account when signed in (§13); ignored when signed out.
              api.updateMe({ theme: o.value }).catch(() => undefined);
            }}
          />
          <span>{o.label}</span>
        </label>
      ))}
    </fieldset>
  );
}
