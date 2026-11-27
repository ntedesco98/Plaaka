'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError } from '@plaaka/api-client';
import type { ThemePreference } from '@plaaka/types';
import type { LocationInput, MeResponse } from '@plaaka/validation';
import { LocationPicker } from '@/components/account/LocationPicker';
import { ErrorSummary, type FormErrors } from '@/components/forms/ErrorSummary';
import { Field, PasswordField } from '@/components/forms/Field';
import { SubmitButton } from '@/components/forms/SubmitButton';
import { api } from '@/lib/api';
import { announce } from '@/lib/announce';
import { fromApi } from '@/lib/form-errors';
import { applyTheme } from '@/lib/theme';

const THEMES: Array<{ value: ThemePreference; label: string }> = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

export function Settings() {
  const router = useRouter();
  const [me, setMe] = useState<MeResponse | null>(null);

  useEffect(() => {
    api
      .me()
      .then((m) => {
        setMe(m);
        applyTheme(m.theme);
      })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) router.replace('/login');
      });
  }, [router]);

  if (!me) return <p role="status">Loading your settings…</p>;

  return (
    <div className="stack">
      <h1>Settings</h1>
      <p className="hint">Signed in as {me.email}</p>
      <ProfileSection me={me} onSaved={setMe} />
      <LocationSection me={me} onSaved={setMe} />
      <ThemeSection me={me} onSaved={setMe} />
      <PasswordSection onChanged={() => router.push('/login')} />
      <section aria-labelledby="signout-heading" className="card stack-sm">
        <h2 id="signout-heading">Sign out</h2>
        <button
          type="button"
          className="button secondary"
          onClick={async () => {
            await api.logout().catch(() => undefined);
            router.push('/');
          }}
        >
          Sign out
        </button>
      </section>
      <DeleteAccountSection onDeleted={() => router.push('/?deleted=1')} />
    </div>
  );
}

function ProfileSection({ me, onSaved }: { me: MeResponse; onSaved: (m: MeResponse) => void }) {
  const [username, setUsername] = useState(me.username);
  const [errors, setErrors] = useState<FormErrors>({});
  const [pending, setPending] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    try {
      onSaved(await api.updateMe({ username }));
      setErrors({});
      announce('Username saved');
    } catch (err) {
      setErrors(fromApi(err));
    } finally {
      setPending(false);
    }
  }
  return (
    <section aria-labelledby="profile-heading" className="card">
      <form onSubmit={submit} noValidate className="stack-sm">
        <h2 id="profile-heading">Profile</h2>
        <ErrorSummary errors={errors} labels={{ username: 'Username' }} />
        <Field name="username" label="Username" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} error={errors.fields?.username} />
        <SubmitButton pending={pending} pendingText="Saving…">
          Save username
        </SubmitButton>
      </form>
    </section>
  );
}

function LocationSection({ me, onSaved }: { me: MeResponse; onSaved: (m: MeResponse) => void }) {
  const initial: LocationInput | null = me.location
    ? {
        ...(me.location.label ? { label: me.location.label } : {}),
        ...(me.location.postalCode ? { postalCode: me.location.postalCode } : {}),
        ...(me.location.coords ? { coords: me.location.coords } : {}),
      }
    : null;
  const [loc, setLoc] = useState<LocationInput | null>(initial);
  const [errors, setErrors] = useState<FormErrors>({});
  async function save(value: LocationInput | null) {
    try {
      onSaved(await api.updateMe({ location: value }));
      setErrors({});
      if (!value) setLoc(null);
      announce(value ? 'Location saved' : 'Location removed');
    } catch (err) {
      setErrors(fromApi(err));
    }
  }
  return (
    <section aria-labelledby="location-settings-heading" className="card stack-sm">
      <h2 id="location-settings-heading">Location</h2>
      <p className="hint">Add your city or ZIP/postal code — it helps us suggest card shows near you. Other users never see it.</p>
      <ErrorSummary errors={errors} />
      <LocationPicker value={loc} onChange={setLoc} errors={errors.fields} />
      <div className="actions">
        <button type="button" className="button primary" disabled={!loc} onClick={() => save(loc)}>
          Save location
        </button>
        {me.location ? (
          <button type="button" className="button secondary" onClick={() => save(null)}>
            Remove location
          </button>
        ) : null}
      </div>
    </section>
  );
}

function ThemeSection({ me, onSaved }: { me: MeResponse; onSaved: (m: MeResponse) => void }) {
  return (
    <section aria-labelledby="appearance-heading" className="card">
      <h2 id="appearance-heading">Appearance</h2>
      <fieldset className="theme-switcher">
        <legend>Theme</legend>
        {THEMES.map((t) => (
          <label key={t.value} className="theme-option">
            <input
              type="radio"
              name="settings-theme"
              value={t.value}
              checked={me.theme === t.value}
              onChange={async () => {
                applyTheme(t.value);
                onSaved(await api.updateMe({ theme: t.value }));
                announce(`${t.label} theme saved`);
              }}
            />
            <span>{t.label}</span>
          </label>
        ))}
      </fieldset>
    </section>
  );
}

function PasswordSection({ onChanged }: { onChanged: () => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [errors, setErrors] = useState<FormErrors>({});
  const [pending, setPending] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    try {
      await api.changePassword(current, next);
      announce('Password changed. Please sign in again.');
      onChanged();
    } catch (err) {
      setErrors(fromApi(err));
    } finally {
      setPending(false);
    }
  }
  return (
    <section aria-labelledby="password-heading" className="card">
      <form onSubmit={submit} noValidate className="stack-sm">
        <h2 id="password-heading">Change password</h2>
        <ErrorSummary errors={errors} labels={{ currentPassword: 'Current password', newPassword: 'New password' }} />
        <PasswordField name="currentPassword" label="Current password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} error={errors.fields?.currentPassword} />
        <PasswordField name="newPassword" label="New password" hint="At least 12 characters. You’ll be signed out everywhere." autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} error={errors.fields?.newPassword} />
        <SubmitButton pending={pending} pendingText="Saving…">
          Change password
        </SubmitButton>
      </form>
    </section>
  );
}

function DeleteAccountSection({ onDeleted }: { onDeleted: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<FormErrors>({});
  const [pending, setPending] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!password) return setErrors({ fields: { deletePassword: 'Enter your password to confirm' } });
    setPending(true);
    try {
      await api.deleteAccount(password);
      dialog.current?.close();
      announce('Your account has been deleted');
      onDeleted();
    } catch (err) {
      setErrors(fromApi(err));
    } finally {
      setPending(false);
    }
  }
  return (
    <section aria-labelledby="delete-heading" className="card danger-zone stack-sm">
      <h2 id="delete-heading">Delete account</h2>
      <p>Permanently delete your account, portfolio, card photos and messages. This can’t be undone.</p>
      <button type="button" className="button danger" onClick={() => dialog.current?.showModal()}>
        Delete my account…
      </button>
      <dialog ref={dialog} aria-labelledby="delete-dialog-title" aria-describedby="delete-dialog-desc" className="dialog">
        <form onSubmit={submit} noValidate className="stack-sm">
          <h2 id="delete-dialog-title">Delete your account?</h2>
          <p id="delete-dialog-desc">
            Everything is deleted immediately and permanently: your account, portfolio, card photos and messages.
          </p>
          <ErrorSummary errors={errors} labels={{ deletePassword: 'Password' }} />
          <PasswordField name="deletePassword" label="Enter your password to confirm" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} error={errors.fields?.deletePassword} />
          <div className="actions">
            <button type="submit" className="button danger" disabled={pending}>
              {pending ? 'Deleting…' : 'Permanently delete account'}
            </button>
            <button type="button" className="button secondary" onClick={() => dialog.current?.close()}>
              Cancel
            </button>
          </div>
        </form>
      </dialog>
    </section>
  );
}
