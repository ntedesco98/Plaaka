import { addSslPinningErrorListener, initializeSslPinning, isSslPinningAvailable } from 'react-native-ssl-public-key-pinning';
import { publicConfig } from '@/config';

/**
 * Certificate (public-key) pinning for the API host (build prompt §15). Pins are the base64
 * SHA-256 of the Subject Public Key Info of the API's key and a backup key, set at build time
 * (EXPO_PUBLIC_API_PINS). Connections to the API with any other key fail. See docs/deploy.md.
 */
export async function startPinning(log: (msg: string) => void = () => undefined): Promise<'on' | 'off'> {
  const host = new URL(publicConfig.apiUrl).hostname;
  if (!isSslPinningAvailable() || host === 'localhost' || publicConfig.apiPins.length < 2) {
    if (!__DEV__) log('Certificate pinning is off: set at least two EXPO_PUBLIC_API_PINS for release builds.');
    return 'off';
  }
  await initializeSslPinning({ [host]: { includeSubdomains: false, publicKeyHashes: publicConfig.apiPins } });
  addSslPinningErrorListener(() => log(`Blocked a connection to ${host} with an unexpected certificate.`));
  return 'on';
}
