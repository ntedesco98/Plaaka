import type { ThemePreference } from '@plaaka/types';
import type { LocationInput } from '@plaaka/validation';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View, Linking } from 'react-native';
import { api } from '@/lib/api';
import { forgetAttestationKey } from '@/lib/attestation';
import { forgetChatKey } from '@/lib/chat';
import { announce } from '@/lib/announce';
import { fromApi, type FormErrors } from '@/lib/form';
import { useSession } from '@/lib/session';
import { useTheme } from '@/theme/ThemeProvider';
import { Body, Button, Card, ErrorSummary, Field, Heading, styles } from '@/ui/primitives';
import { LocationFields } from './LocationFields';

const THEMES: Array<{ value: ThemePreference; label: string }> = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

export function SettingsScreen() {
  const router = useRouter();
  const { me, setMe, signOut } = useSession();
  const { colors, preference, setPreference } = useTheme();
  const [username, setUsername] = useState(me?.username ?? '');
  const [loc, setLoc] = useState<LocationInput | null>(
    me?.location
      ? {
          ...(me.location.label ? { label: me.location.label } : {}),
          ...(me.location.postalCode ? { postalCode: me.location.postalCode } : {}),
          ...(me.location.coords ? { coords: me.location.coords } : {}),
        }
      : null,
  );
  const [errors, setErrors] = useState<FormErrors>({});
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteErrors, setDeleteErrors] = useState<FormErrors>({});
  const [deleting, setDeleting] = useState(false);

  if (!me) {
    return (
      <ScrollView contentContainerStyle={styles.screen}>
        <Heading>Settings</Heading>
        <Body>Sign in to change your settings.</Body>
        <Button label="Sign in" onPress={() => router.replace('/login')} />
      </ScrollView>
    );
  }

  async function save(patch: Parameters<typeof api.updateMe>[0], message: string) {
    try {
      setMe(await api.updateMe(patch));
      setErrors({});
      announce(message);
    } catch (e) {
      setErrors(fromApi(e));
    }
  }

  async function deleteAccount() {
    if (!deletePassword) return setDeleteErrors({ fields: { password: 'Enter your password to confirm' } });
    setDeleting(true);
    try {
      await api.deleteAccount(deletePassword);
      await forgetChatKey().catch(() => undefined);
      await forgetAttestationKey().catch(() => undefined);
      setMe(null);
      announce('Your account has been deleted');
      router.replace('/');
    } catch (e) {
      setDeleteErrors(fromApi(e));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
      <Heading>Settings</Heading>
      <Body muted>Signed in as {me.email}</Body>
      <ErrorSummary form={errors.form} fields={errors.fields} labels={{ username: 'Username' }} />

      <Card>
        <Heading level={2}>Profile</Heading>
        <Field label="Username" value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false} error={errors.fields?.username} />
        <Button label="Save username" onPress={() => save({ username }, 'Username saved')} />
      </Card>

      <Card>
        <Heading level={2}>Location</Heading>
        <Body muted>Add your city or ZIP/postal code — it helps us suggest card shows near you. Other users never see it.</Body>
        <LocationFields value={loc} onChange={setLoc} errors={errors.fields} />
        <View style={styles.row}>
          <Button label="Save location" disabled={!loc} onPress={() => save({ location: loc }, 'Location saved')} />
          {me.location ? (
            <Button variant="secondary" label="Remove location" onPress={async () => {
              setLoc(null);
              await save({ location: null }, 'Location removed');
            }} />
          ) : null}
        </View>
      </Card>

      <Card>
        <Heading level={2}>Appearance</Heading>
        <View accessibilityRole="radiogroup" accessibilityLabel="Theme" style={styles.row}>
          {THEMES.map((t, i) => {
            const selected = preference === t.value;
            return (
              <Pressable
                key={t.value}
                accessibilityRole="radio"
                accessibilityLabel={t.label}
                accessibilityHint={`${i + 1} of ${THEMES.length}`}
                accessibilityState={{ checked: selected }}
                onPress={async () => {
                  setPreference(t.value);
                  await save({ theme: t.value }, `${t.label} theme saved`);
                }}
                style={[styles.button, { backgroundColor: selected ? colors.primary : 'transparent', borderColor: selected ? colors.primary : colors.border, borderRadius: 999 }]}
              >
                <Text style={[styles.buttonText, { color: selected ? colors.onPrimary : colors.text }]}>
                  {selected ? '✓ ' : ''}
                  {t.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </Card>

      <Card>
        <Heading level={2}>Legal</Heading>
        <Button variant="link" label="Help and contact" hint="Emails support@plaaka.com" onPress={() => Linking.openURL('mailto:support@plaaka.com')} />
        <Button variant="link" label="Privacy Policy" onPress={() => router.push('/legal/privacy')} />
        <Button variant="link" label="Terms of Service" onPress={() => router.push('/legal/terms')} />
      </Card>

      <Card>
        <Heading level={2}>Sign out</Heading>
        <Button variant="secondary" label="Sign out" onPress={async () => {
          await signOut();
          announce('Signed out');
          router.replace('/');
        }} />
      </Card>

      <Card danger>
        <Heading level={2}>Delete account</Heading>
        <Body>Permanently delete your account, portfolio, card photos and messages. This can’t be undone.</Body>
        {!confirmingDelete ? (
          <Button variant="danger" label="Delete my account…" onPress={() => {
            setConfirmingDelete(true);
            announce('Confirm account deletion. Enter your password.');
          }} />
        ) : (
          <View style={{ gap: 12 }}>
            <ErrorSummary form={deleteErrors.form} fields={deleteErrors.fields} labels={{ password: 'Password' }} />
            <Field label="Enter your password to confirm" value={deletePassword} onChangeText={setDeletePassword} secureTextEntry autoComplete="current-password" error={deleteErrors.fields?.password} />
            <Button variant="danger" label="Permanently delete account" busy={deleting} onPress={deleteAccount} />
            <Button variant="secondary" label="Cancel" onPress={() => {
              setConfirmingDelete(false);
              setDeletePassword('');
              setDeleteErrors({});
            }} />
          </View>
        )}
      </Card>
    </ScrollView>
  );
}
