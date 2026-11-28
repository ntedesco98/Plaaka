import { addDaysIso, formatDateRange, formatDay, formatTime12, weekStartOf, type ShowSummary, type ShowsWeekResponse } from '@plaaka/validation';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Image, PanResponder, Pressable, ScrollView, Text, View } from 'react-native';
import { api } from '@/lib/api';
import { announce } from '@/lib/announce';
import { useTheme } from '@/theme/ThemeProvider';
import { Body, Button, Heading, styles as ui } from '@/ui/primitives';

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * Weekly show calendar (build prompt §7). Change weeks with the arrow buttons, a horizontal
 * swipe, or — with VoiceOver/TalkBack — by swiping up/down on the week title ("adjustable").
 * "List" shows each show once, with its full dates.
 */
export function ShowsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const today = todayIso();
  const [weekStart, setWeekStart] = useState(weekStartOf(today));
  const [view, setView] = useState<'calendar' | 'list'>('calendar');
  const [data, setData] = useState<ShowsWeekResponse | null>(null);
  const first = useRef(true);

  useEffect(() => {
    let cancelled = false;
    api
      .listShows({ weekStart })
      .then((r) => {
        if (cancelled) return;
        setData(r);
        if (!first.current) announce(`${formatDateRange(r.weekStart, r.weekEnd)}: ${r.shows.length} ${r.shows.length === 1 ? 'show' : 'shows'}`);
        first.current = false;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [weekStart]);

  const shift = useCallback((n: number) => setWeekStart((w) => addDaysIso(w, 7 * n)), []);
  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 25 && Math.abs(g.dx) > Math.abs(g.dy) * 2,
        onPanResponderRelease: (_e, g) => {
          if (Math.abs(g.dx) > 60) shift(g.dx < 0 ? 1 : -1); // swipe left → next week
        },
      }),
    [shift],
  );

  const weekLabel = formatDateRange(weekStart, addDaysIso(weekStart, 6));
  const days = Array.from({ length: 7 }, (_, i) => addDaysIso(weekStart, i));

  return (
    <ScrollView contentContainerStyle={ui.screen} {...pan.panHandlers}>
      <Heading>Card shows</Heading>
      {data ? (
        <View style={[ui.card, { backgroundColor: colors.surfaceAlt, borderColor: colors.divider }]}>
          <Body>
            {data.mode === 'nearby'
              ? `Shows within ${data.radius!.value} ${data.radius!.unit} of your location, nearest first.`
              : 'Showing major shows across the USA and Canada. Add your location in Settings to see shows near you.'}
          </Body>
          {data.mode === 'major' ? <Button variant="link" label="Add your location" onPress={() => router.push('/settings')} /> : null}
        </View>
      ) : null}

      <View style={[ui.row, { alignItems: 'center', justifyContent: 'space-between' }]}>
        <Button variant="secondary" label="← Previous" hint={`Previous week, ${formatDateRange(addDaysIso(weekStart, -7), addDaysIso(weekStart, -1))}`} onPress={() => shift(-1)} />
        <Text
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={`Week of ${weekLabel}`}
          accessibilityHint="Swipe up or down to change the week"
          accessibilityActions={[{ name: 'increment', label: 'Next week' }, { name: 'decrement', label: 'Previous week' }]}
          onAccessibilityAction={(e) => shift(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
          style={[ui.h2, { color: colors.text, flexShrink: 1, textAlign: 'center' }]}
        >
          {weekLabel}
        </Text>
        <Button variant="secondary" label="Next →" hint={`Next week, ${formatDateRange(addDaysIso(weekStart, 7), addDaysIso(weekStart, 13))}`} onPress={() => shift(1)} />
      </View>
      {weekStart !== weekStartOf(today) ? <Button variant="link" label="Back to this week" onPress={() => setWeekStart(weekStartOf(today))} /> : null}

      <View accessibilityRole="radiogroup" accessibilityLabel="View" style={ui.row}>
        {(['calendar', 'list'] as const).map((v, i) => (
          <Pressable
            key={v}
            accessibilityRole="radio"
            accessibilityLabel={v === 'calendar' ? 'Calendar' : 'List'}
            accessibilityHint={`${i + 1} of 2`}
            accessibilityState={{ checked: view === v }}
            onPress={() => setView(v)}
            style={[ui.button, { borderRadius: 999, borderColor: view === v ? colors.primary : colors.border, backgroundColor: view === v ? colors.primary : 'transparent' }]}
          >
            <Text style={[ui.buttonText, { color: view === v ? colors.onPrimary : colors.text }]}>
              {view === v ? '✓ ' : ''}
              {v === 'calendar' ? 'Calendar' : 'List'}
            </Text>
          </Pressable>
        ))}
      </View>

      {!data ? (
        <Body>Loading shows…</Body>
      ) : view === 'calendar' ? (
        days.map((d) => {
          const todays = data.shows.filter((s) => s.days.some((x) => x.date === d));
          return (
            <View key={d} style={{ gap: 8 }}>
              <Heading level={2}>{`${formatDay(d)}${d === today ? ' · Today' : ''}`}</Heading>
              {todays.length ? todays.map((s) => <ShowTile key={s.id} show={s} day={d} onPress={() => router.push({ pathname: '/shows/[id]', params: { id: s.id } })} />) : <Body muted>No shows</Body>}
            </View>
          );
        })
      ) : data.shows.length ? (
        data.shows.map((s) => <ShowTile key={s.id} show={s} onPress={() => router.push({ pathname: '/shows/[id]', params: { id: s.id } })} />)
      ) : (
        <Body>No shows this week. Try the next week.</Body>
      )}
    </ScrollView>
  );
}

function ShowTile({ show, day, onPress }: { show: ShowSummary; day?: string; onPress: () => void }) {
  const { colors } = useTheme();
  const d = day ? show.days.find((x) => x.date === day) : undefined;
  const when = day ? (d?.opens ? `${formatTime12(d.opens)}${d.closes ? ` to ${formatTime12(d.closes)}` : ''}` : null) : formatDateRange(show.firstDay, show.lastDay);
  const status = show.status === 'cancelled' ? 'Cancelled' : show.status === 'postponed' ? 'Postponed' : null;
  const dist = show.distance ? (show.distance.mi < 1 ? 'under 1 mile away' : `${Math.round(show.distance.mi)} ${Math.round(show.distance.mi) === 1 ? 'mile' : 'miles'} away`) : null;
  const label = [show.name, status, when, `${show.city}, ${show.region}`, dist, !day && show.isMajor ? 'Major show' : null].filter(Boolean).join(', ');
  // Logos are public images, so no auth headers are needed.
  const logo = useMemo(() => ({ uri: api.imageUrl(show.logoUrl) }), [show.logoUrl]);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={[ui.card, { flexDirection: 'row', gap: 12, borderColor: colors.divider, backgroundColor: colors.surface, minHeight: 44 }]}>
      <Image source={logo} style={{ width: 48, height: 48, borderRadius: 8 }} accessibilityElementsHidden importantForAccessibility="no" />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[ui.body, { color: colors.text, fontWeight: '600' }]}>{show.name}</Text>
        {status ? <Text style={[ui.hint, { color: colors.danger, fontWeight: '700' }]}>{status}</Text> : null}
        <Text style={[ui.hint, { color: colors.textMuted }]}>{[when, `${show.city}, ${show.region}`, dist].filter(Boolean).join(' · ')}</Text>
      </View>
    </Pressable>
  );
}
