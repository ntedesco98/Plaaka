import { ApiError } from '@plaaka/api-client';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView } from 'react-native';
import { api } from '@/lib/api';
import { announce } from '@/lib/announce';
import { fromApi, type FormErrors } from '@/lib/form';
import { useSession } from '@/lib/session';
import { Button, ErrorSummary, Field, Heading, styles } from '@/ui/primitives';

export function LoginScreen() {
  const router = useRouter();
  const { setMe } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<FormErrors>({});
  const [unverified, setUnverified] = useState(false);
  const [pending, setPending] = useState(false);

  async function submit() {
    const fields: Record<string, string> = {};
    if (!email) fields.email = 'Enter your email address';
    if (!password) fields.password = 'Enter your password';
    if (Object.keys(fields).length) return setErrors({ fields });
    setPending(true);
    setErrors({});
    try {
      const me = await api.login({ email, password });
      setMe(me);
      announce(`Signed in as ${me.username}`);
      router.replace('/');
    } catch (e) {
      setUnverified(e instanceof ApiError && e.code === 'email_not_verified');
      setErrors(fromApi(e));
    } finally {
      setPending(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
      <Heading>Sign in</Heading>
      <ErrorSummary form={errors.form} fields={errors.fields} labels={{ email: 'Email', password: 'Password' }} />
      {unverified ? (
        <Button variant="secondary" label="Resend confirmation email" onPress={async () => {
          await api.resendVerification(email).catch(() => undefined);
          announce('We sent another confirmation email.');
        }} />
      ) : null}
      <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="emailAddress" error={errors.fields?.email} />
      <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" textContentType="password" error={errors.fields?.password} onSubmitEditing={submit} />
      <Button label="Sign in" onPress={submit} busy={pending} />
      <Button variant="link" label="Forgot your password?" onPress={() => router.push('/forgot-password')} />
      <Button variant="link" label="New to Plaaka? Create an account" onPress={() => router.replace('/signup')} />
    </ScrollView>
  );
}
