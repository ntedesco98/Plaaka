import { ApiError } from '@plaaka/api-client';
import { fromBase64, safetyCode, type ChatPayload } from '@plaaka/chat-crypto';
import type { ConversationResponse, MessagesResponse } from '@plaaka/validation';
import { useEffect, useRef, useState } from 'react';
import { Alert, ScrollView, Switch, Text, View } from 'react-native';
import { api } from '@/lib/api';
import { announce } from '@/lib/announce';
import { decryptAll, describeMeetup, ensureChatKey, SAFETY_TIP, sendEncrypted, type Decrypted } from '@/lib/chat';
import { useSession } from '@/lib/session';
import { useTheme } from '@/theme/ThemeProvider';
import { Body, Button, Card, Field, Heading, styles as ui } from '@/ui/primitives';
import { ReportForm } from './ReportForm';

export const POLL_MS = 4000;

const REASON_TEXT: Record<NonNullable<MessagesResponse['reason']>, string> = {
  outside_zone: 'You’re outside the show zone. This chat is read-only until you’re back inside.',
  no_access: 'Check in at the show to send messages. You can still read this chat.',
  blocked: 'You can’t message each other.',
  show_ended: 'This show has ended.',
  recipient_has_no_key: 'This person hasn’t opened Plaaka chat yet.',
  stale_key: 'Encryption keys changed. Refreshing…',
};

/** "3:30 PM", "3:30pm" or "15:30" → today at that time, local. */
export function parseMeetupTime(s: string, now = new Date()): Date | null {
  const m = /^\s*(\d{1,2})(?::(\d{2}))?\s*([ap]\.?m\.?)?\s*$/i.exec(s);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  const ap = m[3]?.[0]?.toLowerCase();
  if (ap) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (ap === 'p' ? 12 : 0);
  }
  if (h > 23 || min > 59) return null;
  const d = new Date(now);
  d.setHours(h, min, 0, 0);
  return d;
}

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

export function ChatScreen({ conversationId }: { conversationId: string }) {
  const { me } = useSession();
  const { colors } = useTheme();
  const [conv, setConv] = useState<ConversationResponse | null>(null);
  const [gone, setGone] = useState<string | null>(null);
  const [messages, setMessages] = useState<Decrypted[]>([]);
  const [canSend, setCanSend] = useState(false);
  const [reason, setReason] = useState<MessagesResponse['reason']>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [meetup, setMeetup] = useState<{ time: string; spot: string; note: string } | null>(null);
  const [meetupError, setMeetupError] = useState<string | undefined>();
  const [mode, setMode] = useState<'chat' | 'report' | 'safety'>('chat');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const keyRef = useRef<Awaited<ReturnType<typeof ensureChatKey>> | null>(null);
  const [myPublicKey, setMyPublicKey] = useState<Uint8Array | null>(null);
  const lastId = useRef<string | undefined>(undefined);

  // Load the conversation and this device's key, then poll for new ciphertext.
  useEffect(() => {
    if (!me) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fail = (e: unknown) => {
      if (e instanceof ApiError && e.status === 404) {
        // Show ended: chats are deleted on the server; drop everything held in memory too.
        setMessages([]);
        setConv(null);
        setGone(e.message);
        announce(e.message);
        return true;
      }
      return false;
    };
    const poll = async (c: ConversationResponse) => {
      try {
        const r = await api.listMessages(c.id, lastId.current);
        if (!alive) return;
        setCanSend(r.canSend);
        setReason(r.reason);
        if (r.messages.length) {
          lastId.current = r.messages[r.messages.length - 1]!.id;
          const fresh = decryptAll(r.messages, c, { userId: me.id, ...keyRef.current! });
          setMessages((m) => [...m, ...fresh.filter((x) => !m.some((y) => y.id === x.id))]);
          for (const x of fresh) if (!x.mine && x.ok) announce(`${c.peer.username}: ${x.payload.type === 'text' ? x.payload.text : describeMeetup(x.payload)}`);
        }
      } catch (e) {
        if (fail(e)) return;
      }
      if (alive) timer = setTimeout(() => void poll(c), POLL_MS);
    };
    (async () => {
      try {
        keyRef.current = await ensureChatKey();
        setMyPublicKey(keyRef.current.keys.publicKey);
        const c = await api.getConversation(conversationId);
        if (!alive) return;
        setConv(c);
        lastId.current = undefined;
        setMessages([]);
        await poll(c);
      } catch (e) {
        if (!fail(e)) setGone('Couldn’t open this chat. Check your connection.');
      }
    })();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [conversationId, me]);

  if (gone) return <Body>{gone}</Body>;
  if (!conv || !me) return <Body>Opening encrypted chat…</Body>;

  const peer = conv.peer;
  const send = async (payload: ChatPayload) => {
    setBusy(true);
    try {
      let r = await sendEncrypted(conv, { userId: me.id, ...keyRef.current! }, payload);
      if (!r.ok && r.code === 'stale_key') {
        // Someone reinstalled: fetch the current keys and try once more.
        const fresh = await api.getConversation(conv.id);
        setConv(fresh);
        r = await sendEncrypted(fresh, { userId: me.id, ...keyRef.current! }, payload);
      }
      if (!r.ok) {
        announce(r.message);
        if (r.code === 'outside_zone' || r.code === 'no_access' || r.code === 'blocked') {
          setCanSend(false);
          setReason(r.code);
        }
        Alert.alert('Message not sent', r.message);
        return false;
      }
      lastId.current = r.message.id;
      setMessages((m) => [...m, { id: r.message.id, mine: true, sentAt: r.message.sentAt, senderId: me.id, ok: true, payload }]);
      announce('Sent');
      return true;
    } finally {
      setBusy(false);
    }
  };

  if (mode === 'safety') {
    return (
      <ScrollView contentContainerStyle={ui.screen}>
        <Heading focusOnMount>Safety code</Heading>
        <Body>{`Compare this code with ${peer.username}’s screen. If it matches, no one can read your messages but the two of you.`}</Body>
        <Text style={[ui.h1, { color: colors.text, letterSpacing: 2 }]} accessibilityLabel={peer.key && myPublicKey ? safetyCode(myPublicKey!, fromBase64(peer.key.publicKey)).split('').join(' ') : undefined}>
          {peer.key && myPublicKey ? safetyCode(myPublicKey!, fromBase64(peer.key.publicKey)) : 'Not available yet'}
        </Text>
        <Button label="Back to chat" onPress={() => setMode('chat')} />
      </ScrollView>
    );
  }

  if (mode === 'report') {
    const mineAndTheirs = messages.filter((m) => m.ok);
    return (
      <ScrollView contentContainerStyle={ui.screen}>
        <Heading focusOnMount>{`Report ${peer.username}`}</Heading>
        <Body>Your messages are end-to-end encrypted, so our team can only see the ones you choose to include.</Body>
        {mineAndTheirs.map((m) => (
          <View key={m.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 }}>
            <Text style={[ui.body, { color: colors.text, flex: 1 }]} accessibilityElementsHidden importantForAccessibility="no">
              {`${m.mine ? 'You' : peer.username}: ${m.ok ? (m.payload.type === 'text' ? m.payload.text : describeMeetup(m.payload)) : ''}`}
            </Text>
            <Switch
              accessibilityLabel={`Include: ${m.mine ? 'You' : peer.username}, ${timeOf(m.sentAt)}: ${m.ok ? (m.payload.type === 'text' ? m.payload.text : describeMeetup(m.payload)) : ''}`}
              value={picked.has(m.id)}
              onValueChange={(v) =>
                setPicked((s) => {
                  const n = new Set(s);
                  if (v) n.add(m.id);
                  else n.delete(m.id);
                  return n;
                })
              }
            />
          </View>
        ))}
        <ReportForm
          title="Why are you reporting?"
          base={{
            kind: picked.size ? 'message' : 'user',
            targetUserId: peer.userId,
            showId: conv.showId,
            messages: mineAndTheirs.filter((m) => picked.has(m.id)).map((m) => ({ messageId: m.id, senderId: m.senderId, sentAt: m.sentAt, text: m.ok ? (m.payload.type === 'text' ? m.payload.text : describeMeetup(m.payload)) : '' })),
          }}
          onDone={() => setMode('chat')}
          onCancel={() => setMode('chat')}
        />
      </ScrollView>
    );
  }

  return (
    <ScrollView contentContainerStyle={ui.screen} keyboardShouldPersistTaps="handled">
      <Heading>{peer.username}</Heading>
      {peer.vendor ? <Body>{`★ Vendor · Table ${peer.vendor.tableNumber}`}</Body> : null}
      <Body muted>🔒 End-to-end encrypted. Chats are deleted when the show ends.</Body>

      {!canSend && reason ? (
        <View accessible accessibilityRole="alert" style={[ui.card, { borderColor: colors.danger, borderWidth: 2 }]}>
          <Body>{REASON_TEXT[reason]}</Body>
        </View>
      ) : null}

      {messages.length === 0 ? (
        <View accessible style={[ui.card, { borderColor: colors.border }]}>
          <Body>{SAFETY_TIP}</Body>
        </View>
      ) : null}

      <View accessibilityRole="list" accessibilityLabel="Messages" style={{ gap: 8 }}>
        {messages.map((m) => {
          const who = m.mine ? 'You' : peer.username;
          const body = !m.ok ? 'This message was encrypted for another device and can’t be shown here.' : m.payload.type === 'text' ? m.payload.text : describeMeetup(m.payload);
          const isMeetup = m.ok && m.payload.type === 'meetup';
          return (
            <View
              key={m.id}
              accessible
              accessibilityLabel={`${who}, ${timeOf(m.sentAt)}: ${body}${isMeetup ? `. ${SAFETY_TIP}` : ''}`}
              style={[ui.card, { alignSelf: m.mine ? 'flex-end' : 'flex-start', maxWidth: '88%', borderColor: m.mine ? colors.primary : colors.border, borderWidth: isMeetup ? 2 : 1 }]}
            >
              <Text style={[ui.hint, { color: colors.textMuted }]}>{`${who} · ${timeOf(m.sentAt)}`}</Text>
              <Text style={[ui.body, { color: colors.text, fontWeight: isMeetup ? '700' : '400' }]}>{body}</Text>
              {isMeetup ? <Text style={[ui.hint, { color: colors.text }]}>{SAFETY_TIP}</Text> : null}
            </View>
          );
        })}
      </View>

      {meetup ? (
        <Card>
          <Heading level={2}>Propose a meetup</Heading>
          <Body>{SAFETY_TIP}</Body>
          <Field label="Time" hint="For example 3:30 PM" value={meetup.time} onChangeText={(time) => setMeetup({ ...meetup, time })} error={meetupError} />
          <Field label="Where on the show floor" hint="A table number or a landmark, like “Table B12” or “the main entrance inside”" value={meetup.spot} onChangeText={(spot) => setMeetup({ ...meetup, spot })} />
          <Field label="Note" optional value={meetup.note} onChangeText={(note) => setMeetup({ ...meetup, note })} />
          <View style={ui.row}>
            <Button
              label="Send proposal"
              busy={busy}
              disabled={!canSend}
              onPress={async () => {
                const at = parseMeetupTime(meetup.time);
                const problem = !at ? 'Enter a time like 3:30 PM' : !meetup.spot.trim() ? 'Enter where to meet' : null;
                if (problem || !at) {
                  setMeetupError(problem ?? undefined);
                  announce(problem ?? '');
                  return;
                }
                setMeetupError(undefined);
                if (await send({ type: 'meetup', at: at.toISOString(), spot: meetup.spot.trim(), ...(meetup.note.trim() ? { note: meetup.note.trim() } : {}) })) setMeetup(null);
              }}
            />
            <Button variant="secondary" label="Cancel" onPress={() => setMeetup(null)} />
          </View>
        </Card>
      ) : (
        <View style={{ gap: 8 }}>
          <Field label="Message" value={draft} onChangeText={setDraft} multiline maxLength={2000} editable={canSend} hint={canSend ? undefined : 'Sending is paused while you’re outside the show zone'} />
          <View style={ui.row}>
            <Button
              label="Send"
              busy={busy}
              disabled={!canSend || !draft.trim()}
              onPress={async () => {
                if (await send({ type: 'text', text: draft.trim() })) setDraft('');
              }}
            />
            <Button variant="secondary" label="Propose a meetup" disabled={!canSend} onPress={() => setMeetup({ time: '', spot: '', note: '' })} />
          </View>
        </View>
      )}

      <View style={ui.row}>
        <Button variant="link" label="Safety code" onPress={() => setMode('safety')} />
        <Button variant="link" label={`Report ${peer.username}`} onPress={() => setMode('report')} />
        {!conv.blocked ? (
          <Button
            variant="link"
            label={`Block ${peer.username}`}
            onPress={() =>
              Alert.alert(`Block ${peer.username}?`, 'They won’t be able to message you or see your cards, and you won’t see theirs.', [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Block',
                  style: 'destructive',
                  onPress: async () => {
                    await api.block(peer.userId);
                    setConv({ ...conv, blocked: true });
                    setCanSend(false);
                    setReason('blocked');
                    announce(`${peer.username} is blocked`);
                  },
                },
              ])
            }
          />
        ) : null}
      </View>
    </ScrollView>
  );
}
