import { MINIMUM_AGE, TERMS_VERSION } from '@plaaka/legal';
import { ageOn, signupRequest, type LocationInput } from '@plaaka/validation';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { api } from '@/lib/api';
import { announce } from '@/lib/announce';
import { fromApi, fromZod, type FormErrors } from '@/lib/form';
import { useTheme } from '@/theme/ThemeProvider';
import { Body, Button, ErrorSummary, Field, Heading, styles } from '@/ui/primitives';
import { LocationFields } from './LocationFields';

const LABELS = { email: 'Email', username: 'Username', password: 'Password', dateOfBirth: 'Date of birth', acceptTerms: 'Terms' };
type Step = 'account' | 'location' | 'done';

const pad = (s: string) => s.padStart(2, '0');

export function SignupScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const [step, setStep] = useState<Step>('account');
  const [errors, setErrors] = useState<FormErrors>({});
  const [pending, setPending] = useState(false);
  const [f, setF] = useState({ email: '', username: '', password: '', month: '', day: '', year: '', acceptTerms: false });
  const [location, setLocation] = useState<LocationInput | null>(null);
  const dob = f.year && f.month && f.day ? `${f.year}-${pad(f.month)}-${pad(f.day)}` : '';
  const set = (k: keyof typeof f) => (v: string) => setF((s) => ({ ...s, [k]: v }));

  function go(next: Step, message: string) {
    setErrors({});
    setStep(next);
    announce(message);
  }

  function submitAccount() {
    const parsed = signupRequest.omit({ location: true }).safeParse({
      email: f.email,
      username: f.username,
      password: f.password,
      dateOfBirth: dob,
      acceptTerms: f.acceptTerms || undefined,
      termsVersion: TERMS_VERSION,
    });
    if (!parsed.success) return setErrors(fromZod(parsed.error));
    if (ageOn(dob) < MINIMUM_AGE) return setErrors({ fields: { dateOfBirth: `You must be ${MINIMUM_AGE} or older to use Plaaka` } });
    go('location', 'Step 2 of 2: add your location, optional');
  }

  async function finish(withLocation: boolean) {
    setPending(true);
    try {
      await api.signup({
        email: f.email,
        username: f.username,
        password: f.password,
        dateOfBirth: dob,
        acceptTerms: true,
        termsVersion: TERMS_VERSION,
        ...(withLocation && location ? { location } : {}),
      });
      go('done', 'Account created. Check your email to confirm your address.');
    } catch (e) {
      const err = fromApi(e);
      if (Object.keys(err.fields ?? {}).some((k) => !k.startsWith('location'))) setStep('account');
      setErrors(err);
    } finally {
      setPending(false);
    }
  }

  if (step === 'done') {
    return (
      <ScrollView contentContainerStyle={styles.screen}>
        <Heading focusOnMount>Check your email</Heading>
        <Body>We sent a confirmation link to {f.email}. Open it to finish creating your account, then sign in.</Body>
        <Button variant="secondary" label="Send the email again" onPress={async () => {
          await api.resendVerification(f.email).catch(() => undefined);
          announce('We sent another confirmation email.');
        }} />
        <Button label="Go to sign in" onPress={() => router.replace('/login')} />
      </ScrollView>
    );
  }

  if (step === 'location') {
    return (
      <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
        <Body muted>Step 2 of 2</Body>
        <Heading focusOnMount>Where do you usually go to card shows?</Heading>
        <Body muted>Add your city or ZIP/postal code — it helps us suggest card shows near you. You can skip this and add it later in Settings.</Body>
        <ErrorSummary form={errors.form} fields={errors.fields} />
        <LocationFields value={location} onChange={setLocation} errors={errors.fields} />
        <Button label="Save and create account" onPress={() => finish(true)} busy={pending} disabled={!location} />
        <Button variant="secondary" label="Skip for now" onPress={() => finish(false)} disabled={pending} />
        <Button variant="link" label="Back to account details" onPress={() => go('account', 'Step 1 of 2: account details')} />
      </ScrollView>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
      <Body muted>Step 1 of 2</Body>
      <Heading>Create your Plaaka account</Heading>
      <ErrorSummary form={errors.form} fields={errors.fields} labels={LABELS} />
      <Field label="Email" value={f.email} onChangeText={set('email')} keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="emailAddress" error={errors.fields?.email} />
      <Field
        label="Username"
        hint="3–24 characters. Letters, numbers, underscores or periods. Other attendees see this."
        value={f.username}
        onChangeText={set('username')}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="username-new"
        textContentType="username"
        error={errors.fields?.username}
      />
      <Field label="Password" hint="At least 12 characters. A short phrase works well." value={f.password} onChangeText={set('password')} secureTextEntry autoComplete="new-password" textContentType="newPassword" error={errors.fields?.password} />
      <View style={{ gap: 4 }}>
        <Text style={[styles.label, { color: colors.text }]}>Date of birth</Text>
        <Body muted>{`You must be ${MINIMUM_AGE} or older. We only use this to check your age and don’t store it.`}</Body>
        {errors.fields?.dateOfBirth ? <Text style={[styles.error, { color: colors.danger }]}>⚠ {errors.fields.dateOfBirth}</Text> : null}
        <View style={styles.row}>
          <View style={{ flex: 1, minWidth: 80 }}>
            <Field label="Birth month" placeholder="MM" value={f.month} onChangeText={set('month')} keyboardType="number-pad" maxLength={2} autoComplete="birthdate-month" error={errors.fields?.dateOfBirth ? 'Check your date of birth' : undefined} />
          </View>
          <View style={{ flex: 1, minWidth: 80 }}>
            <Field label="Birth day" placeholder="DD" value={f.day} onChangeText={set('day')} keyboardType="number-pad" maxLength={2} autoComplete="birthdate-day" />
          </View>
          <View style={{ flex: 1.4, minWidth: 100 }}>
            <Field label="Birth year" placeholder="YYYY" value={f.year} onChangeText={set('year')} keyboardType="number-pad" maxLength={4} autoComplete="birthdate-year" />
          </View>
        </View>
      </View>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: f.acceptTerms }}
        accessibilityLabel={`I’m ${MINIMUM_AGE} or older and I agree to the Terms of Service and Privacy Policy`}
        accessibilityHint={errors.fields?.acceptTerms}
        onPress={() => setF((s) => ({ ...s, acceptTerms: !s.acceptTerms }))}
        style={{ flexDirection: 'row', gap: 12, alignItems: 'center', minHeight: 44 }}
      >
        <View style={{ width: 28, height: 28, borderRadius: 6, borderWidth: 2, borderColor: errors.fields?.acceptTerms ? colors.danger : colors.border, backgroundColor: f.acceptTerms ? colors.primary : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
          {f.acceptTerms ? <Text style={{ color: colors.onPrimary, fontWeight: '700' }}>✓</Text> : null}
        </View>
        <View style={{ flex: 1 }}>
          <Body>{`I’m ${MINIMUM_AGE} or older and I agree to the Terms of Service and Privacy Policy`}</Body>
        </View>
      </Pressable>
      <View style={styles.row}>
        <Button variant="link" label="Read the Terms of Service" onPress={() => router.push('/legal/terms')} />
        <Button variant="link" label="Read the Privacy Policy" onPress={() => router.push('/legal/privacy')} />
      </View>
      <Button label="Continue" onPress={submitAccount} />
      <Button variant="link" label="Already have an account? Sign in" onPress={() => router.replace('/login')} />
    </ScrollView>
  );
}
