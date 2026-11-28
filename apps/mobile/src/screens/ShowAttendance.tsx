import { ApiError } from '@plaaka/api-client';
import { formatPrice, type CardResponse, type CheckinResponse, type PresenceResponse, type RegistrationResponse, type ShowDetail } from '@plaaka/validation';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, Switch, Text, View } from 'react-native';
import { api } from '@/lib/api';
import { announce } from '@/lib/announce';
import { checkIn, PresenceWatcher } from '@/lib/checkin';
import { useSession } from '@/lib/session';
import { openWebCheckout, webCheckoutAvailable } from '@/lib/webCheckout';
import { useTheme } from '@/theme/ThemeProvider';
import { Body, Button, Card, Field, Heading, styles as ui } from '@/ui/primitives';

/**
 * Register (free), choose visible cards, vendor table, check in at the show, and unlock it.
 * Check-in and payment decisions are all made by the server (build prompt §8, §15).
 */
export function ShowAttendance({ show }: { show: ShowDetail }) {
  const router = useRouter();
  const { me } = useSession();
  const { colors } = useTheme();
  const [reg, setReg] = useState<RegistrationResponse | null | undefined>(undefined);
  const [cards, setCards] = useState<CardResponse[]>([]);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CheckinResponse | null>(null);
  const [presence, setPresence] = useState<PresenceResponse | null>(null);
  const watcher = useRef<PresenceWatcher | null>(null);
  const [buying, setBuying] = useState(false);

  useEffect(() => {
    if (!me) return;
    let cancelled = false;
    (async () => {
      const c = (await api.listCards({ limit: 200, sort: 'name' }).catch(() => ({ cards: [] as CardResponse[] }))).cards.filter((x) => x.status === 'identified');
      const r = await api.getRegistration(show.id).catch((e: unknown) => (e instanceof ApiError && e.status === 404 ? null : undefined));
      if (!cancelled) {
        setCards(c);
        setReg(r ?? null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [me, show.id]);

  /** "Buy on plaaka.com" in a browser sheet, then refresh so the saved card shows up. */
  const buyOnWeb = async () => {
    setBuying(true);
    try {
      const outcome = await openWebCheckout([show.id]);
      if (outcome === 'completed' || outcome === 'closed') {
        const r = await api.getRegistration(show.id).catch(() => null);
        if (r) {
          setReg(r);
          if (r.prepay && result?.status === 'payment_required') setResult(null);
        }
      }
    } finally {
      setBuying(false);
    }
  };

  // Re-verify location every few minutes while checked in today (build prompt §8).
  const activeToday = !!reg?.today || result?.status === 'checked_in';
  useEffect(() => {
    if (!activeToday) return;
    const w = new PresenceWatcher(show.id, setPresence);
    watcher.current = w;
    w.start();
    return () => w.stop();
  }, [activeToday, show.id]);

  if (!me) return <Button label="Sign in to register" onPress={() => router.push('/login')} />;
  if (reg === undefined) return <Body>Loading your registration…</Body>;

  if (!reg || editing) {
    return (
      <RegisterForm
        show={show}
        cards={cards}
        existing={reg ?? undefined}
        onDone={(r) => {
          const first = !reg;
          setReg(r);
          setEditing(false);
          announce(first ? `You’re registered for ${show.name}` : 'Registration updated');
          // Right after registering, offer to buy the pass on the web (ADR 0002; store rules permitting).
          if (first && !r.prepay && r.pass?.status !== 'paid' && webCheckoutAvailable(r.webCheckoutStorefronts)) {
            const p = `${formatPrice(show.price)} ${show.price.currency}`;
            Alert.alert('Get your show pass now?', `Save a card on plaaka.com. You’ll be charged ${p} once, only when you check in at the show.`, [
              { text: 'Not now', style: 'cancel' },
              { text: 'Buy on plaaka.com', onPress: () => void buyOnWeb() },
            ]);
          }
        }}
      />
    );
  }

  const price = `${formatPrice(show.price)} ${show.price.currency}`;
  const canBuyOnWeb = !reg.showEnded && !reg.prepay && reg.pass?.status !== 'paid' && webCheckoutAvailable(reg.webCheckoutStorefronts);
  return (
    <View style={{ gap: 12 }}>
      <Body>{`You’re registered. ${reg.cardIds.length} ${reg.cardIds.length === 1 ? 'card' : 'cards'} will be visible while the show is on.${reg.vendor ? ` Vendor table ${reg.vendor.tableNumber}.` : ''}`}</Body>
      {reg.showEnded ? <Body>This show has ended.</Body> : null}

      {!reg.showEnded ? (
        <>
          {activeToday ? (
            <View accessible accessibilityRole="summary" style={[ui.card, { borderColor: colors.success, borderWidth: 2 }]}>
              <Text style={[ui.body, { color: colors.text, fontWeight: '700' }]}>✓ Checked in today</Text>
              <Body>{presence ? (presence.inZone ? 'You’re in the show zone. Messaging is on.' : 'You’ve left the show zone. Messaging is paused.') : 'Verifying your location…'}</Body>
            </View>
          ) : null}
          {activeToday ? (
            <View style={ui.row}>
              <Button label="Search cards at this show" onPress={() => router.push({ pathname: '/shows/[id]/search', params: { id: show.id } })} />
              <Button variant="secondary" label="Messages" onPress={() => router.push({ pathname: '/shows/[id]/messages', params: { id: show.id } })} />
            </View>
          ) : null}
          {activeToday ? null : (
            <Button
              label="Check in"
              busy={busy}
              hint="Verifies your location at the show"
              onPress={async () => {
                setBusy(true);
                try {
                  const r = await checkIn(show.id, show.name);
                  if (r.status !== 'error') setResult(r);
                } finally {
                  setBusy(false);
                }
              }}
            />
          )}
          {result?.status === 'rejected' ? (
            <View accessible accessibilityRole="alert" style={[ui.card, { borderColor: colors.danger }]}>
              <Body>{result.message}</Body>
            </View>
          ) : null}
          {result?.status === 'payment_required' ? (
            <Card>
              <Heading level={2}>Unlock this show</Heading>
              {result.failureCode ? <Body>Your saved card was declined.</Body> : null}
              <Body>{`${price}, once for every day of the show.`}</Body>
              {/* Store billing ("Show Pass") needs the store products and a purchase library; see ADR 0002. */}
              <Button label={`Unlock show for ${price}`} disabled onPress={() => undefined} hint="In-app purchase isn’t set up in this build yet" />
              {result.webPurchaseUrl ? <Button variant="secondary" label="Buy on plaaka.com" busy={buying} onPress={buyOnWeb} hint="Opens secure checkout in a browser window" /> : null}
            </Card>
          ) : null}
          {canBuyOnWeb && result?.status !== 'payment_required' ? (
            <Card>
              <Heading level={2}>Buy your pass on plaaka.com</Heading>
              <Body>{`Save a card now and skip paying at the door. You’re charged ${price} once, only when you check in. If you don’t go, you pay nothing.`}</Body>
              <Button label="Buy on plaaka.com" busy={buying} onPress={buyOnWeb} hint="Opens secure checkout in a browser window" />
            </Card>
          ) : null}
          {!activeToday && reg.pass?.status !== 'paid' ? <Body muted>{reg.prepay ? `Your saved card will be charged ${price} when you first check in.` : `You’ll pay ${price} when you first check in.`}</Body> : null}
          <Button variant="secondary" label="Change visible cards or vendor details" onPress={() => setEditing(true)} />
        </>
      ) : null}
    </View>
  );
}

function RegisterForm({ show, cards, existing, onDone }: { show: ShowDetail; cards: CardResponse[]; existing?: RegistrationResponse; onDone: (r: RegistrationResponse) => void }) {
  const { colors } = useTheme();
  const [selected, setSelected] = useState<Set<string>>(() => new Set(existing ? existing.cardIds : cards.filter((c) => c.forTrade).map((c) => c.id)));
  const [vendor, setVendor] = useState(!!existing?.vendor);
  const [table, setTable] = useState(existing?.vendor?.tableNumber ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <View style={{ gap: 12 }}>
      <Heading level={2}>Cards visible at this show</Heading>
      <Body muted>Cards marked for trade or sale are selected for you. Others see them only while the show is on, after checking in.</Body>
      {cards.length === 0 ? <Body>You have no identified cards yet. You can still register now.</Body> : null}
      {cards.map((c) => (
        <View key={c.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 }}>
          <Text style={[ui.body, { color: colors.text, flex: 1 }]} accessibilityElementsHidden importantForAccessibility="no">
            {c.description}
          </Text>
          <Switch
            accessibilityLabel={c.description}
            value={selected.has(c.id)}
            onValueChange={(v) =>
              setSelected((s) => {
                const n = new Set(s);
                if (v) n.add(c.id);
                else n.delete(c.id);
                return n;
              })
            }
          />
        </View>
      ))}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 }}>
        <Text style={[ui.body, { color: colors.text, flex: 1 }]} accessibilityElementsHidden importantForAccessibility="no">
          I have a table at this show
        </Text>
        <Switch accessibilityLabel="I have a table at this show" value={vendor} onValueChange={setVendor} />
      </View>
      {vendor ? <Field label="Table number" value={table} onChangeText={setTable} error={error ?? undefined} hint="Shown with a vendor badge so buyers can walk right over." /> : null}
      <Button
        label={existing ? 'Save changes' : 'Register (free)'}
        busy={busy}
        onPress={async () => {
          if (vendor && !table.trim()) {
            setError('Enter your table number');
            announce('Enter your table number');
            return;
          }
          setBusy(true);
          try {
            const body = { cardIds: [...selected], vendor: vendor ? { tableNumber: table.trim() } : null };
            onDone(existing ? await api.updateRegistration(show.id, body) : await api.register(show.id, body));
          } catch (e) {
            announce((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      />
    </View>
  );
}
