import { createHash, createPublicKey, verify as verifySig, X509Certificate } from 'node:crypto';
import { decode } from 'cbor-x';

/**
 * Apple App Attest verification, following "Validating apps that connect to your server"
 * (developer.apple.com/documentation/devicecheck). No network calls: the certificate chain is
 * checked against Apple's App Attestation Root CA, which the deployment provides as a file.
 */

const sha256 = (...parts: Buffer[]) => createHash('sha256').update(Buffer.concat(parts)).digest();
const NONCE_OID = Buffer.from('06092a864886f763640802', 'hex'); // 1.2.840.113635.100.8.2
const AAGUID_PROD = Buffer.concat([Buffer.from('appattest'), Buffer.alloc(7)]);
const AAGUID_DEV = Buffer.from('appattestdevelop');

export class AttestError extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

export interface AppleConfig {
  /** "TEAMID.bundleId" */
  appId: string;
  rootCaPem: string;
  allowDevelopment: boolean;
  now?: () => Date;
}

interface AuthData {
  rpIdHash: Buffer;
  flags: number;
  signCount: number;
  aaguid?: Buffer;
  credentialId?: Buffer;
}

function parseAuthData(b: Buffer, attested: boolean): AuthData {
  if (b.length < 37) throw new AttestError('auth_data_short');
  const out: AuthData = { rpIdHash: b.subarray(0, 32), flags: b[32]!, signCount: b.readUInt32BE(33) };
  if (attested) {
    if (b.length < 55) throw new AttestError('auth_data_short');
    out.aaguid = b.subarray(37, 53);
    const len = b.readUInt16BE(53);
    out.credentialId = b.subarray(55, 55 + len);
    if (out.credentialId.length !== len) throw new AttestError('auth_data_short');
  }
  return out;
}

/** Reads one DER TLV at `i`: returns tag, value start and end. */
function tlv(buf: Buffer, i: number): { tag: number; start: number; end: number } {
  const tag = buf[i]!;
  let len = buf[i + 1]!;
  let start = i + 2;
  if (len & 0x80) {
    const n = len & 0x7f;
    if (n < 1 || n > 4) throw new AttestError('bad_der');
    len = 0;
    for (let k = 0; k < n; k++) len = (len << 8) | buf[start + k]!;
    start += n;
  }
  if (start + len > buf.length) throw new AttestError('bad_der');
  return { tag, start, end: start + len };
}

/** The 32-byte nonce in Apple's extension: OCTET STRING { SEQUENCE { [1] { OCTET STRING nonce } } }. */
export function extractNonce(certDer: Buffer): Buffer {
  const at = certDer.indexOf(NONCE_OID);
  if (at < 0) throw new AttestError('nonce_extension_missing');
  let i = at + NONCE_OID.length;
  let t = tlv(certDer, i);
  if (t.tag === 0x01) {
    i = t.end; // optional `critical` BOOLEAN
    t = tlv(certDer, i);
  }
  if (t.tag !== 0x04) throw new AttestError('bad_nonce_extension');
  const seq = tlv(certDer, t.start);
  if (seq.tag !== 0x30) throw new AttestError('bad_nonce_extension');
  const ctx = tlv(certDer, seq.start);
  if (ctx.tag !== 0xa1) throw new AttestError('bad_nonce_extension');
  const oct = tlv(certDer, ctx.start);
  if (oct.tag !== 0x04 || oct.end - oct.start !== 32) throw new AttestError('bad_nonce_extension');
  return certDer.subarray(oct.start, oct.end);
}

/**
 * Verifies a key attestation (once per install). Returns the key's public key (SPKI DER) and the
 * App Store receipt, to store against the key id.
 */
export function verifyAttestation(cfg: AppleConfig, input: { keyId: string; attestation: string; challenge: string }) {
  const now = cfg.now?.() ?? new Date();
  let obj: { fmt?: string; attStmt?: { x5c?: Uint8Array[]; receipt?: Uint8Array }; authData?: Uint8Array };
  try {
    obj = decode(Buffer.from(input.attestation, 'base64'));
  } catch {
    throw new AttestError('bad_cbor');
  }
  if (obj?.fmt !== 'apple-appattest' || !obj.attStmt?.x5c?.length || obj.attStmt.x5c.length < 2 || !obj.authData) throw new AttestError('bad_format');

  // 1. Certificate chain: credential cert ← intermediate ← Apple App Attestation Root CA.
  const [leaf, inter] = obj.attStmt.x5c.map((c) => new X509Certificate(Buffer.from(c))) as [X509Certificate, X509Certificate];
  const root = new X509Certificate(cfg.rootCaPem);
  for (const [cert, issuer] of [
    [leaf, inter],
    [inter, root],
  ] as const) {
    if (!cert.checkIssued(issuer) || !cert.verify(issuer.publicKey)) throw new AttestError('untrusted_chain');
    if (new Date(cert.validFrom) > now || new Date(cert.validTo) < now) throw new AttestError('cert_expired');
  }

  // 2–4. nonce = SHA256(authData ‖ SHA256(challenge)) must equal the leaf's extension.
  const authData = Buffer.from(obj.authData);
  const clientDataHash = sha256(Buffer.from(input.challenge, 'utf8'));
  if (!extractNonce(leaf.raw).equals(sha256(authData, clientDataHash))) throw new AttestError('nonce_mismatch');

  // 5. The key id is SHA256 of the leaf's uncompressed public key point.
  const spki = leaf.publicKey.export({ type: 'spki', format: 'der' });
  const point = spki.subarray(spki.length - 65);
  const keyId = Buffer.from(input.keyId, 'base64');
  if (!sha256(point).equals(keyId)) throw new AttestError('key_id_mismatch');

  // 6–9. authenticator data.
  const ad = parseAuthData(authData, true);
  if (!ad.rpIdHash.equals(sha256(Buffer.from(cfg.appId)))) throw new AttestError('app_id_mismatch');
  if (ad.signCount !== 0) throw new AttestError('counter_not_zero');
  const okAaguid = ad.aaguid!.equals(AAGUID_PROD) || (cfg.allowDevelopment && ad.aaguid!.equals(AAGUID_DEV));
  if (!okAaguid) throw new AttestError('wrong_environment');
  if (!ad.credentialId!.equals(keyId)) throw new AttestError('credential_id_mismatch');

  return { publicKey: spki, receipt: obj.attStmt.receipt ? Buffer.from(obj.attStmt.receipt) : null };
}

/**
 * Verifies a per-request assertion. `clientData` is the exact string the app passed to
 * generateAssertionAsync (which signs SHA256 of it). Returns the new counter to store.
 */
export function verifyAssertion(cfg: Pick<AppleConfig, 'appId'>, input: { assertion: string; clientData: string; publicKey: Buffer; lastCounter: number }): number {
  let obj: { signature?: Uint8Array; authenticatorData?: Uint8Array };
  try {
    obj = decode(Buffer.from(input.assertion, 'base64'));
  } catch {
    throw new AttestError('bad_cbor');
  }
  if (!obj?.signature || !obj.authenticatorData) throw new AttestError('bad_format');
  const authData = Buffer.from(obj.authenticatorData);
  const clientDataHash = sha256(Buffer.from(input.clientData, 'utf8'));
  const key = createPublicKey({ key: input.publicKey, format: 'der', type: 'spki' });
  // ECDSA P-256 / SHA-256 over authenticatorData ‖ clientDataHash (i.e. valid for the nonce).
  if (!verifySig('sha256', Buffer.concat([authData, clientDataHash]), key, Buffer.from(obj.signature))) throw new AttestError('bad_signature');
  const ad = parseAuthData(authData, false);
  if (!ad.rpIdHash.equals(sha256(Buffer.from(cfg.appId)))) throw new AttestError('app_id_mismatch');
  if (ad.signCount <= input.lastCounter) throw new AttestError('replayed_counter');
  return ad.signCount;
}
