import { useState } from 'react';
import { ScrollView } from 'react-native';
import { api } from '@/lib/api';
import { fromApi, type FormErrors } from '@/lib/form';
import { Body, Button, ErrorSummary, Field, Heading, styles } from '@/ui/primitives';

export function ForgotPasswordScreen() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});
  if (sent) {
    return (
      <ScrollView contentContainerStyle={styles.screen}>
        <Heading focusOnMount>Check your email</Heading>
        <Body>If there’s a Plaaka account for {email}, we’ve sent a link to reset its password. The link expires in 30 minutes.</Body>
      </ScrollView>
    );
  }
  return (
    <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
      <Heading>Reset your password</Heading>
      <Body>Enter the email you signed up with and we’ll send you a link.</Body>
      <ErrorSummary form={errors.form} fields={errors.fields} labels={{ email: 'Email' }} />
      <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" error={errors.fields?.email} />
      <Button
        label="Send reset link"
        busy={pending}
        onPress={async () => {
          if (!email) return setErrors({ fields: { email: 'Enter your email address' } });
          setPending(true);
          try {
            await api.requestPasswordReset(email);
            setSent(true);
          } catch (e) {
            setErrors(fromApi(e));
          } finally {
            setPending(false);
          }
        }}
      />
    </ScrollView>
  );
}
