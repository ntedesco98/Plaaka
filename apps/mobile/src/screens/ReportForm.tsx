import { REPORT_REASONS, type ReportRequest } from '@plaaka/validation';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { api } from '@/lib/api';
import { announce } from '@/lib/announce';
import { fromApi, type FormErrors } from '@/lib/form';
import { useTheme } from '@/theme/ThemeProvider';
import { Body, Button, Card, ErrorSummary, Field, Heading, styles as ui } from '@/ui/primitives';

const LABELS: Record<(typeof REPORT_REASONS)[number], string> = {
  scam_or_fraud: 'Scam or fraud',
  harassment: 'Harassment',
  counterfeit: 'Fake or altered card',
  unsafe_meetup: 'Unsafe meetup request',
  inappropriate: 'Inappropriate content',
  other: 'Something else',
};

/** Report a listing, a person, or chosen messages (build prompt §11). Goes to the support inbox. */
export function ReportForm({ base, title, note, onDone, onCancel }: { base: Omit<ReportRequest, 'reason'>; title: string; note?: string; onDone: () => void; onCancel: () => void }) {
  const { colors } = useTheme();
  const [reason, setReason] = useState<(typeof REPORT_REASONS)[number] | null>(null);
  const [details, setDetails] = useState('');
  const [errors, setErrors] = useState<FormErrors>({});
  const [busy, setBusy] = useState(false);
  return (
    <Card>
      <Heading level={2}>{title}</Heading>
      {note ? <Body muted>{note}</Body> : null}
      <ErrorSummary form={errors.form} fields={errors.fields} labels={{ reason: 'Reason' }} />
      <View accessibilityRole="radiogroup" accessibilityLabel="Reason" style={{ gap: 8 }}>
        {REPORT_REASONS.map((r) => (
          <Pressable
            key={r}
            accessibilityRole="radio"
            accessibilityLabel={LABELS[r]}
            accessibilityState={{ checked: reason === r }}
            onPress={() => setReason(r)}
            style={[ui.button, { justifyContent: 'flex-start', borderColor: reason === r ? colors.primary : colors.border, backgroundColor: reason === r ? colors.primary : 'transparent' }]}
          >
            <Text style={[ui.buttonText, { color: reason === r ? colors.onPrimary : colors.text }]}>{`${reason === r ? '✓ ' : ''}${LABELS[r]}`}</Text>
          </Pressable>
        ))}
      </View>
      <Field label="What happened?" optional multiline value={details} onChangeText={setDetails} />
      <View style={ui.row}>
        <Button
          label="Send report"
          busy={busy}
          onPress={async () => {
            if (!reason) return setErrors({ fields: { reason: 'Choose a reason' } });
            setBusy(true);
            try {
              await api.report({ ...base, reason, ...(details.trim() ? { details: details.trim() } : {}) });
              announce('Report sent. Our team will review it.');
              onDone();
            } catch (e) {
              setErrors(fromApi(e));
            } finally {
              setBusy(false);
            }
          }}
        />
        <Button variant="secondary" label="Cancel" onPress={onCancel} />
      </View>
    </Card>
  );
}
