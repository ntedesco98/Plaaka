import type { CardListQuery, CardResponse } from '@plaaka/validation';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Image, Pressable, Text, View } from 'react-native';
import { api } from '@/lib/api';
import { announce } from '@/lib/announce';
import { useTheme } from '@/theme/ThemeProvider';
import { Body, Button, Field, Heading, styles as ui } from '@/ui/primitives';
import { useAuthedImage } from './CardDetailScreen';

const CATEGORIES: Array<{ value: CardListQuery['category'] | undefined; label: string }> = [
  { value: undefined, label: 'All' },
  { value: 'sports', label: 'Sports' },
  { value: 'tcg', label: 'TCG' },
  { value: 'non_sports', label: 'Non-sports' },
];

const STATUS_LABEL: Record<CardResponse['status'], string> = {
  processing: 'Identifying',
  needs_review: 'Needs details',
  identified: '',
  failed: 'Failed',
};

export function PortfolioScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const [cards, setCards] = useState<CardResponse[]>([]);
  const [total, setTotal] = useState(0);
  const [q, setQ] = useState('');
  const [category, setCategory] = useState<CardListQuery['category']>();
  const [gradedOnly, setGradedOnly] = useState(false);
  const [view, setView] = useState<'grid' | 'list'>('grid');

  const load = useCallback(async () => {
    const r = await api.listCards({ q: q || undefined, category, graded: gradedOnly ? 'true' : undefined, sort: 'newest' }).catch(() => null);
    if (!r) return;
    setCards(r.cards);
    setTotal(r.total);
    announce(`${r.total} ${r.total === 1 ? 'card' : 'cards'}`);
  }, [q, category, gradedOnly]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const chip = (label: string, selected: boolean, onPress: () => void) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={`${label} filter`}
      onPress={onPress}
      style={[ui.button, { borderRadius: 999, paddingHorizontal: 14, borderColor: selected ? colors.primary : colors.border, backgroundColor: selected ? colors.primary : 'transparent' }]}
    >
      <Text style={[ui.buttonText, { color: selected ? colors.onPrimary : colors.text }]}>
        {selected ? '✓ ' : ''}
        {label}
      </Text>
    </Pressable>
  );

  return (
    <FlatList
      key={view}
      data={cards}
      numColumns={view === 'grid' ? 2 : 1}
      keyExtractor={(c) => c.id}
      contentContainerStyle={[ui.screen, { gap: 12 }]}
      columnWrapperStyle={view === 'grid' ? { gap: 12 } : undefined}
      ListHeaderComponent={
        <View style={{ gap: 12, marginBottom: 8 }}>
          <Heading>My cards</Heading>
          <Button label="Add a card" onPress={() => router.push('/cards/capture')} hint="Photograph the front and back" />
          <Field label="Search your cards" value={q} onChangeText={setQ} onSubmitEditing={() => void load()} returnKeyType="search" placeholder="Player, character, set…" />
          <View style={ui.row}>{CATEGORIES.map((c) => chip(c.label, category === c.value, () => setCategory(c.value)))}</View>
          <View style={ui.row}>
            {chip('Graded only', gradedOnly, () => setGradedOnly((g) => !g))}
            {chip(view === 'grid' ? 'Show as list' : 'Show as grid', false, () => setView((v) => (v === 'grid' ? 'list' : 'grid')))}
          </View>
          <Body muted>{`${total} ${total === 1 ? 'card' : 'cards'}`}</Body>
        </View>
      }
      ListEmptyComponent={<Body>No cards yet. Add your first card to start your portfolio.</Body>}
      renderItem={({ item }) => <CardTile card={item} layout={view} onPress={() => router.push({ pathname: '/cards/[id]', params: { id: item.id } })} />}
    />
  );
}

function CardTile({ card, layout, onPress }: { card: CardResponse; layout: 'grid' | 'list'; onPress: () => void }) {
  const { colors } = useTheme();
  const src = useAuthedImage(card.images.frontThumb);
  const status = STATUS_LABEL[card.status];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${card.description}${status ? `, ${status}` : ''}`}
      onPress={onPress}
      style={{ flex: layout === 'grid' ? 1 : undefined, flexDirection: layout === 'grid' ? 'column' : 'row', gap: 10, minHeight: 44, padding: 8, borderRadius: 12, borderWidth: 1, borderColor: colors.divider, backgroundColor: colors.surface }}
    >
      {src ? (
        <Image source={src} accessibilityElementsHidden importantForAccessibility="no" style={{ width: layout === 'grid' ? '100%' : 64, aspectRatio: 5 / 7, borderRadius: 6 }} resizeMode="cover" />
      ) : null}
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={[ui.body, { color: colors.text, fontWeight: '600' }]} numberOfLines={layout === 'grid' ? 3 : undefined}>
          {card.description}
        </Text>
        {status ? <Text style={[ui.hint, { color: card.status === 'needs_review' ? colors.warning : colors.textMuted, fontWeight: '600' }]}>{`● ${status}`}</Text> : null}
      </View>
    </Pressable>
  );
}
