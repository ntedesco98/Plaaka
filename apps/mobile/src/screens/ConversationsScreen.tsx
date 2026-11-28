import type { ConversationResponse } from '@plaaka/validation';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, Text } from 'react-native';
import { api } from '@/lib/api';
import { useTheme } from '@/theme/ThemeProvider';
import { Body, Heading, styles as ui } from '@/ui/primitives';

/** Chats at this show. They're deleted when the show ends (build prompt §11). */
export function ConversationsScreen({ showId }: { showId: string }) {
  const router = useRouter();
  const { colors } = useTheme();
  const [list, setList] = useState<ConversationResponse[] | null>(null);
  useFocusEffect(
    useCallback(() => {
      api.listConversations(showId).then(
        (r) => setList(r.conversations),
        () => setList([]),
      );
    }, [showId]),
  );
  return (
    <FlatList
      contentContainerStyle={ui.screen}
      data={list ?? []}
      keyExtractor={(c) => c.id}
      ListHeaderComponent={
        <>
          <Heading>Messages</Heading>
          <Body muted>End-to-end encrypted. Deleted when the show ends.</Body>
        </>
      }
      ListEmptyComponent={list ? <Body>No chats yet. Search the show and tap Message on a card.</Body> : <Body>Loading…</Body>}
      renderItem={({ item }) => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${item.peer.username}${item.peer.vendor ? `, vendor at table ${item.peer.vendor.tableNumber}` : ''}${item.blocked ? ', blocked' : ''}`}
          onPress={() => router.push({ pathname: '/shows/[id]/chat/[cid]', params: { id: showId, cid: item.id } })}
          style={[ui.card, { borderColor: colors.border, marginTop: 8, minHeight: 44 }]}
        >
          <Text style={[ui.body, { color: colors.text, fontWeight: '700' }]}>{item.peer.username}</Text>
          {item.peer.vendor ? <Text style={[ui.body, { color: colors.text }]}>{`★ Vendor · Table ${item.peer.vendor.tableNumber}`}</Text> : null}
        </Pressable>
      )}
    />
  );
}
