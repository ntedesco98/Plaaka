import { formatDateRange, formatDay, formatPrice, formatTime12, tzAbbreviation, type ShowDetail } from '@plaaka/validation';
import { useEffect, useState } from 'react';
import { Image, Linking, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { api } from '@/lib/api';
import { announce } from '@/lib/announce';
import { fromApi, type FormErrors } from '@/lib/form';
import { useTheme } from '@/theme/ThemeProvider';
import { Body, Button, Card, ErrorSummary, Field, Heading, styles as ui } from '@/ui/primitives';

export function ShowDetailScreen({ id }: { id: string }) {
  const { colors } = useTheme();
  const [show, setShow] = useState<ShowDetail | null | 'missing'>(null);
  useEffect(() => {
    api
      .getShow(id)
      .then(setShow)
      .catch(() => setShow('missing'));
  }, [id]);

  if (show === null) return <Body>Loading show…</Body>;
  if (show === 'missing') return <Heading>Show not found</Heading>;

  const tz = tzAbbreviation(show.timezone, show.firstDay);
  const address = [show.addressLine, `${show.city}, ${show.region}${show.postalCode ? ` ${show.postalCode}` : ''}`].filter(Boolean).join(', ');
  const q = encodeURIComponent(`${show.venueName}, ${address}`);
  const openMaps = () =>
    Linking.openURL(Platform.OS === 'ios' ? `https://maps.apple.com/?q=${q}&ll=${show.lat},${show.lng}` : `geo:${show.lat},${show.lng}?q=${show.lat},${show.lng}(${encodeURIComponent(show.venueName)})`);

  return (
    <ScrollView contentContainerStyle={ui.screen}>
      <View style={{ flexDirection: 'row', gap: 16, alignItems: 'center' }}>
        <Image
          source={{ uri: api.imageUrl(show.logoUrl) }}
          style={{ width: 72, height: 72, borderRadius: 12 }}
          accessible={!show.logoIsPlaceholder}
          accessibilityRole="image"
          accessibilityLabel={show.logoIsPlaceholder ? undefined : `${show.name} logo`}
        />
        <View style={{ flex: 1 }}>
          <Heading>{show.name}</Heading>
          <Body muted>{`${formatDateRange(show.firstDay, show.lastDay)} · ${show.city}, ${show.region}`}</Body>
        </View>
      </View>

      {show.status !== 'scheduled' ? (
        <View accessible accessibilityRole="alert" style={[ui.card, { borderColor: colors.danger, borderWidth: 2 }]}>
          <Body>{show.status === 'cancelled' ? 'This show has been cancelled. Check with the organizer for updates.' : 'This show has been postponed. Check with the organizer for updates.'}</Body>
        </View>
      ) : null}

      <Card>
        <Heading level={2}>Dates and hours</Heading>
        {show.days.map((d) => (
          <Body key={d.date}>{`${formatDay(d.date, { weekday: 'long', month: 'long', day: 'numeric' })} · ${d.opens ? `${formatTime12(d.opens)}${d.closes ? ` to ${formatTime12(d.closes)}` : ''}` : 'Hours not listed'}`}</Body>
        ))}
        <Body muted>{`Times are local to the show (${tz}).`}</Body>
      </Card>

      <Card>
        <Heading level={2}>Venue</Heading>
        <Body>{`${show.venueName}\n${address}`}</Body>
        <Button variant="secondary" label="Open in Maps" onPress={openMaps} hint="Opens your maps app" />
      </Card>

      <Card>
        <Heading level={2}>Attend with Plaaka</Heading>
        <Text style={[ui.h1, { color: colors.text }]}>{`${formatPrice(show.price)} ${show.price.currency}`}</Text>
        <Body>Charged only when you check in at the show. One charge covers every day of the show.</Body>
        <Body>{`${show.attendeeCount} ${show.attendeeCount === 1 ? 'Plaaka attendee has' : 'Plaaka attendees have'} registered.`}</Body>
        {show.registered ? <Body>You’re registered for this show.</Body> : <Button label="Register (free)" disabled onPress={() => undefined} hint="Registration opens in the next Plaaka update" />}
        {show.website ? <Button variant="link" label="Organizer’s website" onPress={() => Linking.openURL(show.website!)} /> : null}
      </Card>

      <CorrectionForm showId={show.id} />
    </ScrollView>
  );
}

function CorrectionForm({ showId }: { showId: string }) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<'correction' | 'removal'>('correction');
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');
  const [errors, setErrors] = useState<FormErrors>({});
  const [sent, setSent] = useState(false);
  if (sent) return <Body>Thanks. We received your request and will review it.</Body>;
  if (!open) return <Button variant="link" label="Request a correction or removal" onPress={() => setOpen(true)} />;
  return (
    <Card>
      <Heading level={2}>Request a correction or removal</Heading>
      <ErrorSummary form={errors.form} fields={errors.fields} labels={{ message: 'Details' }} />
      <View accessibilityRole="radiogroup" accessibilityLabel="What do you need?" style={ui.row}>
        {(['correction', 'removal'] as const).map((k) => (
          <Pressable
            key={k}
            accessibilityRole="radio"
            accessibilityLabel={k === 'correction' ? 'Correct something' : 'Remove this show'}
            accessibilityState={{ checked: kind === k }}
            onPress={() => setKind(k)}
            style={[ui.button, { borderColor: kind === k ? colors.primary : colors.border, backgroundColor: kind === k ? colors.primary : 'transparent' }]}
          >
            <Text style={[ui.buttonText, { color: kind === k ? colors.onPrimary : colors.text }]}>{`${kind === k ? '✓ ' : ''}${k === 'correction' ? 'Correct something' : 'Remove this show'}`}</Text>
          </Pressable>
        ))}
      </View>
      <Field label="Details" value={message} onChangeText={setMessage} multiline error={errors.fields?.message} />
      <Field label="Your email" optional value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" />
      <Button
        label="Send request"
        onPress={async () => {
          if (message.trim().length < 10) return setErrors({ fields: { message: 'Tell us what needs to change (at least 10 characters)' } });
          try {
            await api.requestShowCorrection(showId, { kind, message, ...(email ? { email } : {}) });
            setSent(true);
            announce('Thanks. We received your request.');
          } catch (e) {
            setErrors(fromApi(e));
          }
        }}
      />
    </Card>
  );
}
