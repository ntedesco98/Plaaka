/* global jest */
/* Native modules that have no JS implementation under Jest. */
jest.mock('@expo/app-integrity', () => ({
  isSupported: false,
  generateKeyAsync: jest.fn(),
  attestKeyAsync: jest.fn(),
  generateAssertionAsync: jest.fn(),
  prepareIntegrityTokenProviderAsync: jest.fn(),
  requestIntegrityCheckAsync: jest.fn(),
}));
jest.mock('react-native-ssl-public-key-pinning', () => ({
  isSslPinningAvailable: () => false,
  initializeSslPinning: jest.fn(async () => undefined),
  addSslPinningErrorListener: jest.fn(),
}));
