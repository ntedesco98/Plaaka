import { ApiError } from '@plaaka/api-client';
import { formatPrice, type ShowListing, type ShowSearchQuery } from '@plaaka/validation';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { FlatList, Image, Pressable, Switch, Text, View } from 'react-native';
import { api } from '@/lib/api';
import { announce } from '@/lib/announce';
import { useTheme } from '@/theme/ThemeProvider';
import { Body, Button, Field, Heading, styles as ui } from '@/ui/primitives';

type Filters = Omit<Partial<ShowSearchQuery>, 'limit' | 'offset'>;
const CATEGORIES = [
  { value: undefined, label: 'All' },
  { value: 'sports', label: 'Sports' },
  { value: 'tcg', label: 'TCG' },
  { value: 'non_sports', label: 'Non-sports' },
] as const;
const GRADED = [
  { value: undefined, label: 'Any' },
  { value: 'graded', label: 'Graded' },
  { value: 'raw', label: 'Raw' },
] as const;

/** Spoken summary of a merged listing (build prompt §9, §12). */
export function describeListing(l: ShowListing): string {
  const who = `${l.ownerCount} ${l.ownerCount === 1 ? 'attendee has' : 'attendees have'} it`;
  const vendors = l.vendorCount ? `, ${l.vendorCount} ${l.vendorCount === 1 ? 'vendor' : 'vendors'}` : '';
  const price = l.lowestPrice ? `, from ${formatPrice(l.lowestPrice)}` : '';
  return `${l.name}, ${l.title}. ${who}${vendors}${price}`;
}

const toMinor = (s: string) => {
  const n = Number(s.replace(/[$,\s]/g, ''));
  return s.trim() && Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : undefined;
};
const toYear = (s: string) => (/^\d{4}$/.test(s.trim()) ? Number(s) : undefined);

/** In-show search: only for attendees verified in the zone today (enforced by the server). */
export function ShowSearchScreen({ showId }: { showId: string }) {
  const router = useRouter();
  const { colors } = useTheme();
  const [q, setQ] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [f, setF] = useState<Filters>({});
  const [text, setText] = useState({ sportOrGame: '', yearFrom: '', yearTo: '', set: '', parallel: '', gradingCompany: '', grade: '', priceMin: '', priceMax: '' });
  const [results, setResults] = useState<{ listings: ShowListing[]; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.searchShow(showId, {
        ...f,
        q: q.trim() || undefined,
        sportOrGame: text.sportOrGame || undefined,
        yearFrom: toYear(text.yearFrom),
        yearTo: toYear(text.yearTo),
        set: text.set || undefined,
        parallel: text.parallel || undefined,
        gradingCompany: text.gradingCompany || undefined,
        grade: text.grade || undefined,
        priceMin: toMinor(text.priceMin),
        priceMax: toMinor(text.priceMax),
        limit: 50,
      });
      setResults(r);
      // Search result counts are announced (build prompt §12).
      announce(`${r.total} ${r.total === 1 ? 'listing' : 'listings'} found`);
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : 'Search isn’t available right now. Check your connection.';
      setError(msg);
      announce(msg);
    } finally {
      setBusy(false);
    }
  }, [showId, q, f, text]);

  useEffect(() => {
    // First load only: later searches run from the Search button.
    const t = setTimeout(() => void run(), 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const segmented = <T,>(label: string, options: ReadonlyArray<{ value: T; label: string }>, value: T, set: (v: T) => void) => (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={ui.row}>
      {options.map((o) => (
        <Pressable
          key={o.label}
          accessibilityRole="radio"
          accessibilityLabel={o.label}
          accessibilityState={{ checked: value === o.value }}
          onPress={() => set(o.value)}
          style={[ui.button, { borderRadius: 999, paddingHorizontal: 14, borderColor: value === o.value ? colors.primary : colors.border, backgroundColor: value === o.value ? colors.primary : 'transparent' }]}
        >
          <Text style={[ui.buttonText, { color: value === o.value ? colors.onPrimary : colors.text }]}>{`${value === o.value ? '✓ ' : ''}${o.label}`}</Text>
        </Pressable>
      ))}
    </View>
  );
  const tf = (key: keyof typeof text, label: string, numeric = false) => (
    <Field label={label} optional value={text[key]} onChangeText={(v) => setText((t) => ({ ...t, [key]: v }))} keyboardType={numeric ? 'numeric' : 'default'} />
  );

  const header = (
    <View style={{ gap: 12 }}>
      <Heading>Search this show</Heading>
      <Field label="Player, character or card name" value={q} onChangeText={setQ} returnKeyType="search" onSubmitEditing={() => void run()} autoCorrect={false} />
      <View style={ui.row}>
        <Button label="Search" busy={busy} onPress={() => void run()} />
        <Button variant="secondary" label={showFilters ? 'Hide filters' : 'Filters'} onPress={() => setShowFilters((v) => !v)} />
      </View>
      {showFilters ? (
        <View style={[ui.card, { borderColor: colors.border }]}>
          <Heading level={2}>Filters</Heading>
          {segmented('Category', CATEGORIES, f.category, (v) => setF((x) => ({ ...x, category: v })))}
          {tf('sportOrGame', 'Sport or game')}
          <View style={ui.row}>
            <View style={{ flex: 1, minWidth: 120 }}>{tf('yearFrom', 'Year from', true)}</View>
            <View style={{ flex: 1, minWidth: 120 }}>{tf('yearTo', 'Year to', true)}</View>
          </View>
          {tf('set', 'Set')}
          {tf('parallel', 'Parallel')}
          {segmented('Grading', GRADED, f.graded, (v) => setF((x) => ({ ...x, graded: v })))}
          {f.graded !== 'raw' ? (
            <>
              {tf('gradingCompany', 'Grading company')}
              {tf('grade', 'Grade')}
            </>
          ) : null}
          <View style={ui.row}>
            <View style={{ flex: 1, minWidth: 120 }}>{tf('priceMin', 'Price from', true)}</View>
            <View style={{ flex: 1, minWidth: 120 }}>{tf('priceMax', 'Price to', true)}</View>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 }}>
            <Text style={[ui.body, { color: colors.text, flex: 1 }]} accessibilityElementsHidden importantForAccessibility="no">
              Vendors only
            </Text>
            <Switch accessibilityLabel="Vendors only" value={!!f.vendorsOnly} onValueChange={(v) => setF((x) => ({ ...x, vendorsOnly: v }))} />
          </View>
          <Button label="Apply filters" busy={busy} onPress={() => void run()} />
        </View>
      ) : null}
      {error ? (
        <View accessible accessibilityRole="alert" style={[ui.card, { borderColor: colors.danger }]}>
          <Body>{error}</Body>
        </View>
      ) : null}
      {results ? <Body muted>{`${results.total} ${results.total === 1 ? 'listing' : 'listings'}`}</Body> : null}
    </View>
  );

  return (
    <FlatList
      contentContainerStyle={ui.screen}
      data={results?.listings ?? []}
      keyExtractor={(l) => l.key}
      ListHeaderComponent={header}
      ListEmptyComponent={results ? <Body>No one at the show has a card like that right now. Try fewer words or filters.</Body> : undefined}
      renderItem={({ item }) => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={describeListing(item)}
          accessibilityHint="Shows who has this card"
          onPress={() => router.push({ pathname: '/shows/[id]/listing/[key]', params: { id: showId, key: item.key } })}
          style={[ui.card, { borderColor: colors.border, flexDirection: 'row', gap: 12, alignItems: 'center', marginBottom: 8, minHeight: 44 }]}
        >
          {item.imageUrl ? <Image source={{ uri: item.imageUrl }} style={{ width: 56, height: 78, borderRadius: 4 }} accessibilityIgnoresInvertColors /> : null}
          <View style={{ flex: 1 }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
            <Text style={[ui.body, { color: colors.text, fontWeight: '700' }]}>{item.name}</Text>
            <Text style={[ui.body, { color: colors.textMuted }]}>{item.title}</Text>
            <Text style={[ui.body, { color: colors.text }]}>
              {`${item.ownerCount} ${item.ownerCount === 1 ? 'attendee' : 'attendees'}${item.vendorCount ? ` · ${item.vendorCount} vendor${item.vendorCount === 1 ? '' : 's'}` : ''}${item.lowestPrice ? ` · from ${formatPrice(item.lowestPrice)}` : ''}`}
            </Text>
          </View>
        </Pressable>
      )}
    />
  );
}
