import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import { api } from '@/lib/api';
import { announce } from '@/lib/announce';
import { CaptureController } from '@/lib/capture-controller';
import { sampleFrame } from '@/lib/frame';
import { speakGuidance } from '@/lib/speech';
import { useTheme } from '@/theme/ThemeProvider';
import { Body, Button, Heading, styles as ui } from '@/ui/primitives';

const SAMPLE_INTERVAL_MS = 700;

export function CaptureScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const [permission, requestPermission] = useCameraPermissions();
  const camera = useRef<CameraView>(null);
  const [guidance, setGuidance] = useState('Point the camera at the card');
  const [side, setSide] = useState<'front' | 'back'>('front');
  const [spoken, setSpoken] = useState(true);
  const [uploading, setUploading] = useState(false);
  /** Bumped to restart guided capture from the front after a failed upload. */
  const [session, setSession] = useState(0);
  const spokenRef = useRef(spoken);
  const frontUri = useRef<string | null>(null);
  const controller = useRef<CaptureController | null>(null);
  const routerRef = useRef(router);

  useEffect(() => {
    spokenRef.current = spoken;
  }, [spoken]);
  useEffect(() => {
    routerRef.current = router;
  }, [router]);

  const upload = useCallback(async (front: string, back: string) => {
    setUploading(true);
    announce('Uploading your card. We’ll identify it in a moment.');
    const form = new FormData();
    // React Native's FormData accepts { uri, name, type } file descriptors.
    form.append('front', { uri: front, name: 'front.jpg', type: 'image/jpeg' } as unknown as Blob);
    form.append('back', { uri: back, name: 'back.jpg', type: 'image/jpeg' } as unknown as Blob);
    try {
      const card = await api.uploadCard(form);
      routerRef.current.replace({ pathname: '/cards/[id]', params: { id: card.id } });
    } catch (e) {
      setUploading(false);
      setSide('front');
      frontUri.current = null;
      setSession((n) => n + 1);
      announce(`Upload failed. ${(e as Error).message} Let’s try again, starting with the front.`);
    }
  }, []);

  useEffect(() => {
    if (!permission?.granted) return;
    const c = new CaptureController({
      snapshot: async () => (await camera.current!.takePictureAsync({ quality: 0.2, skipProcessing: true, shutterSound: false })).uri,
      photo: async () => (await camera.current!.takePictureAsync({ quality: 0.92, shutterSound: true })).uri,
      sample: sampleFrame,
      speak: (m, interrupt) => void speakGuidance(m, { spokenGuidance: spokenRef.current, interrupt }),
      onGuidance: setGuidance,
      onCaptured: (s, uri) => {
        if (s === 'front') {
          frontUri.current = uri;
          setSide('back');
        } else if (frontUri.current) {
          void upload(frontUri.current, uri);
        }
      },
      haptic: () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success),
    });
    controller.current = c;
    let alive = true;
    const loop = async () => {
      while (alive && (await c.tick().catch(() => true))) await new Promise((r) => setTimeout(r, SAMPLE_INTERVAL_MS));
    };
    void loop();
    return () => {
      alive = false;
      c.stop();
    };
  }, [permission?.granted, upload, session]);

  async function pickFromLibrary() {
    const pick = async (label: string) => {
      announce(`Choose the ${label} photo`);
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.92, exif: false });
      return r.canceled ? null : (r.assets[0]?.uri ?? null);
    };
    const front = await pick('front');
    if (!front) return;
    const back = await pick('back');
    if (!back) return;
    controller.current?.stop();
    void upload(front, back);
  }

  if (!permission) return <View />;
  if (!permission.granted) {
    return (
      <View style={[ui.screen, { flex: 1, backgroundColor: colors.background }]}>
        <Heading>Camera access</Heading>
        <Body>Plaaka needs your camera to photograph the front and back of your cards. You can also choose photos you already took.</Body>
        <Button label="Allow camera" onPress={requestPermission} />
        <Button variant="secondary" label="Choose from photo library" onPress={pickFromLibrary} />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <CameraView ref={camera} style={StyleSheet.absoluteFill} facing="back" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
      <View style={s.overlay}>
        <View style={[s.panel, { backgroundColor: colors.surface }]}>
          <Text accessibilityRole="header" style={[ui.h2, { color: colors.text }]}>
            {uploading ? 'Uploading…' : side === 'front' ? 'Front of the card' : 'Back of the card'}
          </Text>
          {/* Guidance is announced by speakGuidance; this text is the visual equivalent. */}
          <Text style={[ui.body, { color: colors.text, fontWeight: '600' }]} accessibilityElementsHidden importantForAccessibility="no">
            {guidance}
          </Text>
          <View style={s.row}>
            <Text style={[ui.body, { color: colors.text, flex: 1 }]} nativeID="spoken-label">
              Spoken guidance
            </Text>
            <Switch value={spoken} onValueChange={setSpoken} accessibilityLabel="Spoken guidance" accessibilityHint="Speaks directions while you photograph the card" />
          </View>
          <Button label={`Take ${side} photo`} onPress={() => controller.current?.capture()} disabled={uploading} hint="Takes the photo now instead of waiting for automatic capture" />
          <Button variant="secondary" label="Choose from photo library" onPress={pickFromLibrary} disabled={uploading} />
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', padding: 16 },
  panel: { borderRadius: 16, padding: 16, gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
});
