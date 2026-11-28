import type { CardDetails, CardResponse, UpdateCardRequest } from '@plaaka/validation';
import { useState } from 'react';
import { Pressable, Switch, Text, View } from 'react-native';
import { useTheme } from '@/theme/ThemeProvider';
import { Body, Button, ErrorSummary, Field, Heading, styles as ui } from '@/ui/primitives';

const LABELS: Record<string, string> = {
  name: 'Player or character',
  year: 'Year',
  manufacturer: 'Manufacturer',
  setName: 'Set',
  cardNumber: 'Card number',
  parallel: 'Parallel or variant',
  subset: 'Subset or insert',
  team: 'Team',
  sportOrGame: 'Sport or game',
};
const IDENTITY = ['name', 'year', 'manufacturer', 'setName', 'cardNumber', 'parallel'] as const;
const MORE = ['subset', 'team', 'sportOrGame'] as const;

/**
 * Edit form for a card. When identification was incomplete it leads with the missing fields
 * (pre-filled with whatever the AI did read), and offers likely catalog matches to pick from.
 */
export function CardForm({ card, onSave, saving, errors }: { card: CardResponse; onSave: (u: UpdateCardRequest) => void; saving: boolean; errors: { form?: string; fields?: Record<string, string> } }) {
  const { colors } = useTheme();
  const [d, setD] = useState<Record<string, string>>(() => Object.fromEntries([...IDENTITY, ...MORE].map((k) => [k, card.details[k] == null ? '' : String(card.details[k])])));
  const [flags, setFlags] = useState({ rookie: !!card.details.rookie, autograph: !!card.details.autograph, relic: !!card.details.relic });
  const [graded, setGraded] = useState(card.grading.graded);
  const [company, setCompany] = useState(card.grading.company ?? '');
  const [grade, setGrade] = useState(card.grading.grade ?? '');
  const [cert, setCert] = useState(card.grading.certNumber ?? '');
  const [price, setPrice] = useState(card.askingPrice ? String(card.askingPrice.amountMinor / 100) : '');
  const [currency, setCurrency] = useState<'USD' | 'CAD'>(card.askingPrice?.currency ?? 'USD');
  const [condition, setCondition] = useState(card.conditionNote ?? '');
  const [forTrade, setForTrade] = useState(card.forTrade);
  const missing = new Set(card.missingFields);
  const ordered = [...IDENTITY].sort((a, b) => Number(missing.has(b)) - Number(missing.has(a)));

  function save() {
    const details: CardDetails = {
      ...Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v.trim() === '' ? null : v.trim()])),
      year: d.year?.trim() ? Number(d.year) : null,
      ...flags,
    };
    const amount = price.trim() ? Math.round(Number(price.replace(/[^0-9.]/g, '')) * 100) : null;
    onSave({
      details,
      grading: { graded, company: graded ? company || null : null, grade: graded ? grade || null : null, certNumber: graded ? cert || null : null },
      askingPrice: amount !== null && Number.isFinite(amount) ? { amountMinor: amount, currency } : null,
      conditionNote: condition.trim() || null,
      forTrade,
    });
  }

  const pick = (alt: CardResponse['alternatives'][number]) => {
    setD((cur) => ({ ...cur, ...Object.fromEntries(IDENTITY.map((k) => [k, alt[k] == null ? cur[k] ?? '' : String(alt[k])])) }));
  };

  return (
    <View style={{ gap: 16 }}>
      {card.status === 'needs_review' ? (
        <View style={[ui.card, { borderColor: colors.warning, backgroundColor: colors.surfaceAlt }]}>
          <Heading level={2}>We need a few details</Heading>
          <Body>We couldn’t confirm exactly which card this is. Fill in what’s missing. We’ve kept everything we could read.</Body>
          {card.missingFields.length ? <Body>{`Missing: ${card.missingFields.map((f) => LABELS[f] ?? f).join(', ')}`}</Body> : null}
        </View>
      ) : null}
      {card.alternatives.length ? (
        <View style={{ gap: 8 }}>
          <Heading level={2}>Is it one of these?</Heading>
          {card.alternatives.map((a, i) => (
            <Pressable
              key={i}
              accessibilityRole="button"
              accessibilityLabel={`Use ${[a.year, a.manufacturer, a.setName, a.name, a.cardNumber ? `#${a.cardNumber}` : null, a.parallel].filter(Boolean).join(' ')}`}
              onPress={() => pick(a)}
              style={[ui.button, { borderColor: colors.border, justifyContent: 'flex-start' }]}
            >
              <Text style={[ui.body, { color: colors.text }]}>{[a.year, a.setName, a.name, a.cardNumber ? `#${a.cardNumber}` : null, a.parallel].filter(Boolean).join(' · ')}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      <ErrorSummary form={errors.form} fields={errors.fields} labels={LABELS} />
      <Heading level={2}>Card details</Heading>
      {ordered.map((k) => (
        <Field
          key={k}
          label={LABELS[k]!}
          hint={missing.has(k) ? 'Needed to identify this card' : undefined}
          value={d[k]}
          onChangeText={(v) => setD((cur) => ({ ...cur, [k]: v }))}
          keyboardType={k === 'year' ? 'number-pad' : 'default'}
          autoCapitalize={k === 'cardNumber' ? 'characters' : 'words'}
          error={errors.fields?.[`details.${k}`]}
          optional={k === 'parallel'}
        />
      ))}
      {MORE.map((k) => (
        <Field key={k} label={LABELS[k]!} optional value={d[k]} onChangeText={(v) => setD((cur) => ({ ...cur, [k]: v }))} />
      ))}
      <Toggle label="Rookie card" value={flags.rookie} onChange={(v) => setFlags((f) => ({ ...f, rookie: v }))} />
      <Toggle label="Autographed" value={flags.autograph} onChange={(v) => setFlags((f) => ({ ...f, autograph: v }))} />
      <Toggle label="Relic or memorabilia" value={flags.relic} onChange={(v) => setFlags((f) => ({ ...f, relic: v }))} />

      <Heading level={2}>Grading</Heading>
      <Toggle label="Graded (in a slab)" value={graded} onChange={setGraded} />
      {graded ? (
        <>
          <Field label="Grading company" hint="For example PSA, BGS, SGC or CGC" value={company} onChangeText={setCompany} autoCapitalize="characters" />
          <Field label="Grade" value={grade} onChangeText={setGrade} />
          <Field label="Cert number" optional value={cert} onChangeText={setCert} autoCapitalize="characters" error={errors.fields?.['grading.certNumber']} />
        </>
      ) : (
        <Field label="Condition note" optional hint="For example: sharp corners, light surface scratch" value={condition} onChangeText={setCondition} multiline />
      )}

      <Heading level={2}>Selling or trading</Heading>
      <Toggle label="Available for trade or sale" value={forTrade} onChange={setForTrade} hint="Cards marked for trade or sale are pre-selected when you register for a show." />
      <Field label="Asking price" optional value={price} onChangeText={setPrice} keyboardType="decimal-pad" />
      <View accessibilityRole="radiogroup" accessibilityLabel="Currency" style={ui.row}>
        {(['USD', 'CAD'] as const).map((c) => (
          <Pressable
            key={c}
            accessibilityRole="radio"
            accessibilityLabel={c === 'USD' ? 'US dollars' : 'Canadian dollars'}
            accessibilityState={{ checked: currency === c }}
            onPress={() => setCurrency(c)}
            style={[ui.button, { borderColor: currency === c ? colors.primary : colors.border, backgroundColor: currency === c ? colors.primary : 'transparent' }]}
          >
            <Text style={[ui.buttonText, { color: currency === c ? colors.onPrimary : colors.text }]}>
              {currency === c ? '✓ ' : ''}
              {c}
            </Text>
          </Pressable>
        ))}
      </View>
      <Button label={card.status === 'needs_review' ? 'Save and identify' : 'Save changes'} onPress={save} busy={saving} />
    </View>
  );
}

function Toggle({ label, value, onChange, hint }: { label: string; value: boolean; onChange: (v: boolean) => void; hint?: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: 12 }}>
      <Text style={[ui.body, { color: colors.text, flex: 1 }]} accessibilityElementsHidden importantForAccessibility="no">
        {label}
      </Text>
      <Switch value={value} onValueChange={onChange} accessibilityLabel={label} accessibilityHint={hint} />
    </View>
  );
}
