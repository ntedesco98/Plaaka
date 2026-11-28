import { formatPrice, type CardResponse, type UpdateCardRequest } from '@plaaka/validation';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Image, ScrollView, View } from 'react-native';
import { api } from '@/lib/api';
import { announce } from '@/lib/announce';
import { fromApi, type FormErrors } from '@/lib/form';
import { useTheme } from '@/theme/ThemeProvider';
import { Body, Button, Card, Heading, styles as ui } from '@/ui/primitives';
import { CardForm } from './CardForm';

export function useAuthedImage(path: string | undefined) {
  const [source, setSource] = useState<{ uri: string; headers: Record<string, string> } | null>(null);
  useEffect(() => {
    if (!path) return;
    void api.imageHeaders().then((headers) => setSource({ uri: api.imageUrl(path), headers }));
  }, [path]);
  return source;
}

export function CardDetailScreen({ id }: { id: string }) {
  const router = useRouter();
  const { colors } = useTheme();
  const [card, setCard] = useState<CardResponse | null>(null);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});
  const [confirmDelete, setConfirmDelete] = useState(false);
  const announcedStatus = useRef<string | null>(null);
  const front = useAuthedImage(card?.images.front);
  const back = useAuthedImage(card?.images.back);

  // Poll while the server identifies the card, then announce the result once.
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    let firstLoad = true;
    const load = async () => {
      const c = await api.getCard(id).catch(() => null);
      const first = firstLoad;
      firstLoad = false;
      if (!alive || !c) return;
      setCard(c);
      if (c.status === 'processing') {
        if (announcedStatus.current !== 'processing') announce('Identifying your card…');
        announcedStatus.current = 'processing';
        timer = setTimeout(load, 1500);
      } else if (announcedStatus.current === 'processing' || (first && c.status === 'needs_review')) {
        announcedStatus.current = c.status;
        announce(c.status === 'identified' ? `Card identified: ${c.description}` : 'We need a few details to identify this card');
      }
    };
    void load();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [id]);

  async function save(u: UpdateCardRequest) {
    setSaving(true);
    try {
      const c = await api.updateCard(id, u);
      setCard(c);
      setErrors({});
      setEditing(false);
      announce(c.status === 'identified' ? `Saved. ${c.description}` : 'Saved. Some details are still missing.');
    } catch (e) {
      setErrors(fromApi(e));
    } finally {
      setSaving(false);
    }
  }

  if (!card) return <Body>Loading…</Body>;
  const showForm = editing || card.status === 'needs_review';

  return (
    <ScrollView contentContainerStyle={ui.screen} keyboardShouldPersistTaps="handled">
      <Heading>{card.status === 'processing' ? 'Identifying…' : card.description}</Heading>
      <View style={ui.row}>
        {[
          ['Front', front],
          ['Back', back],
        ].map(([label, src]) =>
          src ? (
            <Image
              key={label as string}
              source={src as { uri: string; headers: Record<string, string> }}
              accessible
              accessibilityRole="image"
              accessibilityLabel={`${label} of ${card.description}`}
              style={{ width: 150, height: 210, borderRadius: 8, backgroundColor: colors.surfaceAlt }}
              resizeMode="contain"
            />
          ) : null,
        )}
      </View>
      {card.status === 'processing' ? <Body muted>This usually takes a few seconds.</Body> : null}
      {card.status === 'identified' && !editing ? (
        <Card>
          <Body>{card.verified ? 'Matched to the card catalog.' : 'Saved with the details you entered.'}</Body>
          {card.grading.graded ? <Body>{`Graded: ${[card.grading.company, card.grading.grade].filter(Boolean).join(' ')}${card.grading.certNumber ? `, cert ${card.grading.certNumber}` : ''}`}</Body> : null}
          {card.conditionNote ? <Body>{`Condition: ${card.conditionNote}`}</Body> : null}
          {card.askingPrice ? <Body>{`Asking ${formatPrice(card.askingPrice)}`}</Body> : null}
          <Body>{card.forTrade ? 'Available for trade or sale' : 'Not marked for trade or sale'}</Body>
          <Button variant="secondary" label="Edit card" onPress={() => setEditing(true)} />
        </Card>
      ) : null}
      {showForm && card.status !== 'processing' ? <CardForm card={card} onSave={save} saving={saving} errors={errors} /> : null}
      <Card danger>
        {!confirmDelete ? (
          <Button variant="danger" label="Delete card…" onPress={() => setConfirmDelete(true)} />
        ) : (
          <>
            <Body>Delete this card and its photos permanently?</Body>
            <Button
              variant="danger"
              label="Delete permanently"
              onPress={async () => {
                await api.deleteCard(id);
                announce('Card deleted');
                router.replace('/cards');
              }}
            />
            <Button variant="secondary" label="Cancel" onPress={() => setConfirmDelete(false)} />
          </>
        )}
      </Card>
    </ScrollView>
  );
}
