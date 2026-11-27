import type { LegalDocument } from '@plaaka/legal';
import { ScrollView, View } from 'react-native';
import { useTheme } from '@/theme/ThemeProvider';
import { Body, Heading, styles } from '@/ui/primitives';

export function LegalScreen({ doc }: { doc: LegalDocument }) {
  const { colors } = useTheme();
  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <View accessibilityRole="text" style={{ borderWidth: 2, borderStyle: 'dashed', borderColor: colors.warning, borderRadius: 10, padding: 12 }}>
        <Body>{doc.draftNotice}</Body>
      </View>
      <Heading>{doc.title}</Heading>
      <Body muted>{`Last updated ${doc.lastUpdated} · Version ${doc.version}`}</Body>
      {doc.sections.map((s) => (
        <View key={s.id} style={{ gap: 8 }}>
          <Heading level={2}>{s.heading}</Heading>
          {s.paragraphs.map((p) => (
            <Body key={p}>{p}</Body>
          ))}
          {s.bullets?.map((b) => (
            <Body key={b}>{`• ${b}`}</Body>
          ))}
        </View>
      ))}
    </ScrollView>
  );
}
