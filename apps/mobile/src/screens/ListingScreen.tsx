import { ApiError } from '@plaaka/api-client';
import { formatPrice, type ListingOwner, type ListingOwnersResponse } from '@plaaka/validation';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image, ScrollView, Text, View } from 'react-native';
import { api } from '@/lib/api';
import { announce } from '@/lib/announce';
import { useTheme } from '@/theme/ThemeProvider';
import { Body, Button, Card, Heading, styles as ui } from '@/ui/primitives';
import { useAuthedImage } from './CardDetailScreen';
import { ReportForm } from './ReportForm';

/** Who has this card at the show (build prompt §9): vendor badge and table, photos, grade, price. */
export function ListingScreen({ showId, listingKey }: { showId: string; listingKey: string }) {
  const [data, setData] = useState<ListingOwnersResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.listingOwners(showId, listingKey).then(
      (r) => {
        setData(r);
        announce(`${r.owners.length} ${r.owners.length === 1 ? 'attendee has' : 'attendees have'} this card`);
      },
      (e: unknown) => setError(e instanceof ApiError ? e.message : 'Couldn’t load this listing.'),
    );
  }, [showId, listingKey]);

  if (error) return <Body>{error}</Body>;
  if (!data) return <Body>Loading…</Body>;
  return (
    <ScrollView contentContainerStyle={ui.screen}>
      <Heading focusOnMount>{data.listing.name}</Heading>
      <Body muted>{data.listing.title}</Body>
      {data.owners.map((o) => (
        <OwnerCard key={o.cardId} showId={showId} owner={o} />
      ))}
    </ScrollView>
  );
}

function OwnerCard({ showId, owner }: { showId: string; owner: ListingOwner }) {
  const router = useRouter();
  const { colors } = useTheme();
  const front = useAuthedImage(owner.images.front);
  const back = useAuthedImage(owner.images.back);
  const [reporting, setReporting] = useState(false);
  const [reported, setReported] = useState(false);
  const [busy, setBusy] = useState(false);
  const g = owner.grading;
  const grade = g.graded ? `${g.company ?? 'Graded'} ${g.grade ?? ''}`.trim() + (g.certNumber ? `, cert ${g.certNumber}` : '') : 'Raw';
  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <Heading level={2}>{owner.username}</Heading>
        {owner.vendor ? (
          // Badge with text, not color alone (build prompt §12).
          <View accessible accessibilityLabel={`Vendor, table ${owner.vendor.tableNumber}`} style={{ borderWidth: 2, borderColor: colors.primary, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 2 }}>
            <Text style={[ui.body, { color: colors.text, fontWeight: '700' }]}>{`★ Vendor · Table ${owner.vendor.tableNumber}`}</Text>
          </View>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        {front ? <Image source={front} style={{ width: 120, height: 168, borderRadius: 6 }} accessible accessibilityRole="image" accessibilityLabel={`Front of ${owner.username}’s card: ${owner.description}`} /> : null}
        {back ? <Image source={back} style={{ width: 120, height: 168, borderRadius: 6 }} accessible accessibilityRole="image" accessibilityLabel={`Back of ${owner.username}’s card`} /> : null}
      </View>
      <Body>{`Grade: ${grade}`}</Body>
      {owner.conditionNote ? <Body>{`Condition: ${owner.conditionNote}`}</Body> : null}
      <Body>{owner.askingPrice ? `Asking ${formatPrice(owner.askingPrice)} ${owner.askingPrice.currency}` : 'No asking price listed'}</Body>
      <Button
        label={`Message ${owner.username}`}
        busy={busy}
        onPress={async () => {
          setBusy(true);
          try {
            const c = await api.startConversation(showId, owner.userId);
            router.push({ pathname: '/shows/[id]/chat/[cid]', params: { id: showId, cid: c.id } });
          } catch (e) {
            announce(e instanceof ApiError ? e.message : 'Couldn’t open the chat.');
          } finally {
            setBusy(false);
          }
        }}
      />
      {reported ? (
        <Body>Thanks. We received your report.</Body>
      ) : reporting ? (
        <ReportForm
          title="Report this listing"
          base={{ kind: 'listing', targetUserId: owner.userId, showId, cardId: owner.cardId }}
          onDone={() => {
            setReporting(false);
            setReported(true);
          }}
          onCancel={() => setReporting(false)}
        />
      ) : (
        <Button variant="link" label="Report this listing" onPress={() => setReporting(true)} />
      )}
    </Card>
  );
}
