/**
 * Password KDF engine for Text Mode only: Argon2id (RFC 9106) and OpenBSD bcrypt ($2a$/$2b$/$2y$).
 *
 * Pure, framework-free module runnable in both Web Workers and Node.js unit tests.
 */

import { argon2idAsync } from '@noble/hashes/argon2';
import bcrypt from 'bcryptjs';

export interface Argon2Preset {
  id: string;
  label: string;
  m: number; // memory in KiB
  t: number; // iterations
  p: number; // parallelism
  dkLen: number; // derived key length in bytes
}

export interface BcryptPreset {
  id: string;
  label: string;
  cost: number;
}

export const ARGON2ID_PRESETS: readonly Argon2Preset[] = [
  { id: 'owasp-default', label: 'OWASP Default (19 MiB, t=2, p=1)', m: 19456, t: 2, p: 1, dkLen: 32 },
  { id: 'owasp-high', label: 'OWASP High Mem (46 MiB, t=1, p=1)', m: 47104, t: 1, p: 1, dkLen: 32 },
  { id: 'owasp-balanced', label: 'OWASP Balanced (12 MiB, t=3, p=1)', m: 12288, t: 3, p: 1, dkLen: 32 },
  { id: 'owasp-low-mem', label: 'OWASP Low Mem (7 MiB, t=5, p=1)', m: 7168, t: 5, p: 1, dkLen: 32 },
  { id: 'fast-dev', label: 'Fast / Dev (4 MiB, t=2, p=1)', m: 4096, t: 2, p: 1, dkLen: 32 },
];

export const DEFAULT_ARGON2ID_PRESET_ID = 'owasp-default';

export const BCRYPT_PRESETS: readonly BcryptPreset[] = [
  { id: 'owasp-default', label: 'OWASP Default (Cost 10 · 1,024 rounds)', cost: 10 },
  { id: 'cost-11', label: 'Standard+ (Cost 11 · 2,048 rounds)', cost: 11 },
  { id: 'cost-12', label: 'Strong (Cost 12 · 4,096 rounds)', cost: 12 },
  { id: 'cost-13', label: 'High (Cost 13 · 8,192 rounds)', cost: 13 },
  { id: 'fast-dev', label: 'Fast / Dev (Cost 8 · 256 rounds)', cost: 8 },
];

export const DEFAULT_BCRYPT_PRESET_ID = 'owasp-default';

// Browser safety caps when verifying untrusted PHC strings so a pasted hash cannot OOM or hang the tab
export const ARGON2_MAX_MEMORY_KIB = 512 * 1024; // 512 MiB
export const ARGON2_MAX_ITERATIONS = 64;
export const ARGON2_MAX_PARALLELISM = 16;
export const ARGON2_MIN_SALT_BYTES = 8;
export const ARGON2_MAX_SALT_BYTES = 1024;
export const ARGON2_MIN_HASH_BYTES = 4;
export const ARGON2_MAX_HASH_BYTES = 128;

export const BCRYPT_MIN_COST = 4;
export const BCRYPT_MAX_BROWSER_COST = 16;

const utf8Encoder = new TextEncoder();

export function getArgon2Preset(presetId: string): Argon2Preset {
  return ARGON2ID_PRESETS.find((p) => p.id === presetId) ?? ARGON2ID_PRESETS[0];
}

export function getBcryptPreset(presetId: string): BcryptPreset {
  return BCRYPT_PRESETS.find((p) => p.id === presetId) ?? BCRYPT_PRESETS[0];
}

/**
 * Encodes raw bytes as unpadded standard Base64 per the PHC string format specification.
 */
export function encodePhcBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/=+$/, '');
}

/**
 * Decodes unpadded (or padded) standard Base64 strictly into raw bytes, or returns null if malformed.
 */
export function decodePhcBase64(str: string): Uint8Array | null {
  if (!str || str.length === 0) return null;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(str)) return null;
  const unpadded = str.replace(/=+$/, '');
  if (unpadded.length === 0 || unpadded.length % 4 === 1) return null;
  if (str.includes('=') && str.length % 4 !== 0) return null;

  let padded = unpadded;
  while (padded.length % 4 !== 0) {
    padded += '=';
  }

  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function getSecureRandomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

/**
 * Generates a cryptographically random 16-byte salt encoded as a 22-character URL-safe string
 * (22 UTF-8 bytes >= RFC 9106 8-byte minimum, 128 bits of entropy).
 */
export function generateRandomArgon2Salt(): string {
  const bytes = getSecureRandomBytes(16);
  return encodePhcBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_');
}

/**
 * Generates a canonical 22-character OpenBSD bcrypt Base64 salt (16 cryptographically random bytes).
 */
export function generateRandomBcryptSalt(): string {
  const bytes = getSecureRandomBytes(16);
  return bcrypt.encodeBase64(bytes, 16);
}

/**
 * Constant-time equality comparison for equal-length or arbitrary-length byte arrays.
 */
export function constantTimeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

/**
 * Constant-time equality comparison for ASCII/UTF-16 strings (e.g., bcrypt digests).
 */
export function constantTimeEqualStrings(a: string, b: string): boolean {
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

const INVISIBLE_CHARS_PATTERN = /[\u200B-\u200D\uFEFF]/g;

/**
 * Strips invisible BOM/zero-width characters and surrounding whitespace from pasted PHC strings.
 */
export function cleanPhcInput(raw: string): string {
  return raw.replace(INVISIBLE_CHARS_PATTERN, '').trim();
}

export type DetectedPhcType = 'ARGON2ID' | 'BCRYPT' | 'UNSUPPORTED_ARGON2' | null;

/**
 * Quickly identifies whether a trimmed input string looks like a PHC password hash string.
 */
export function detectPhcAlgorithm(raw: string | null | undefined): DetectedPhcType {
  if (!raw) return null;
  const trimmed = cleanPhcInput(raw);
  if (trimmed.startsWith('$argon2id$')) return 'ARGON2ID';
  if (trimmed.startsWith('$argon2i$') || trimmed.startsWith('$argon2d$')) {
    return 'UNSUPPORTED_ARGON2';
  }
  if (/^\$2[abxy]\$/.test(trimmed)) return 'BCRYPT';
  return null;
}

export interface ParsedArgon2idPhc {
  version: 0x10 | 0x13;
  m: number;
  t: number;
  p: number;
  saltB64: string;
  saltBytes: Uint8Array;
  hashB64: string;
  hashBytes: Uint8Array;
}

/**
 * Strictly parses a standard PHC Argon2id string:
 * `$argon2id$v=19$m=19456,t=2,p=1$<b64_salt>$<b64_hash>`
 * (Also accepts legacy v=16 or omitted version segment per RFC 9106 / PHC spec.)
 */
export function parseArgon2idPhc(raw: string): ParsedArgon2idPhc {
  const trimmed = cleanPhcInput(raw);
  if (trimmed.startsWith('$argon2i$') || trimmed.startsWith('$argon2d$')) {
    throw new Error(
      'Detected an Argon2i or Argon2d hash string. Hexy supports Argon2id ($argon2id$...).'
    );
  }
  if (!trimmed.startsWith('$argon2id$')) {
    throw new Error(
      'Invalid Argon2id hash string. Expected PHC format: $argon2id$v=19$m=...,t=...,p=...$<salt>$<hash>.'
    );
  }

  // Split leading empty element: ["", "argon2id", ...rest]
  const parts = trimmed.split('$');
  let version: 0x10 | 0x13 = 0x10;
  let paramsPart: string;
  let saltB64: string;
  let hashB64: string;

  if (parts.length === 6 && parts[2].startsWith('v=')) {
    const vRaw = parts[2].slice(2);
    if (vRaw === '19') {
      version = 0x13;
    } else if (vRaw === '16') {
      version = 0x10;
    } else {
      throw new Error(`Unsupported Argon2id version "v=${vRaw}". Expected v=19 (or legacy v=16).`);
    }
    paramsPart = parts[3];
    saltB64 = parts[4];
    hashB64 = parts[5];
  } else if (parts.length === 5 && parts[2].includes('m=')) {
    // Legacy PHC format without explicit v= segment defaults to v=16 (0x10)
    paramsPart = parts[2];
    saltB64 = parts[3];
    hashB64 = parts[4];
  } else {
    throw new Error(
      'Invalid Argon2id PHC format. Expected $argon2id$v=19$m=<KiB>,t=<iters>,p=<lanes>$<salt>$<hash>.'
    );
  }

  const paramEntries = paramsPart.split(',');
  const paramMap = new Map<string, number>();
  for (const entry of paramEntries) {
    const kv = entry.split('=');
    if (kv.length !== 2) {
      throw new Error(`Invalid Argon2id parameter "${entry}". Expected integer m, t, and p values.`);
    }
    const [k, v] = kv;
    if (k !== 'm' && k !== 't' && k !== 'p') {
      throw new Error(`Unsupported Argon2id parameter "${k}". Expected only m, t, and p.`);
    }
    if (paramMap.has(k)) {
      throw new Error(`Duplicate Argon2id parameter "${k}".`);
    }
    if (!/^\d+$/.test(v)) {
      throw new Error(`Invalid Argon2id parameter "${entry}". Expected integer m, t, and p values.`);
    }
    const num = Number.parseInt(v, 10);
    if (!Number.isSafeInteger(num)) {
      throw new Error(`Argon2id parameter "${k}" is out of range.`);
    }
    paramMap.set(k, num);
  }

  const m = paramMap.get('m');
  const t = paramMap.get('t');
  const p = paramMap.get('p');

  if (m === undefined || t === undefined || p === undefined) {
    throw new Error('Argon2id parameters must include m (memory KiB), t (iterations), and p (parallelism).');
  }
  if (p < 1 || p > ARGON2_MAX_PARALLELISM) {
    throw new Error(
      `Argon2id parallelism p=${p} is outside the supported browser range (1–${ARGON2_MAX_PARALLELISM}).`
    );
  }
  if (t < 1 || t > ARGON2_MAX_ITERATIONS) {
    throw new Error(
      `Argon2id iterations t=${t} is outside the supported browser range (1–${ARGON2_MAX_ITERATIONS}).`
    );
  }
  if (m < 8 * p || m > ARGON2_MAX_MEMORY_KIB) {
    throw new Error(
      `Argon2id memory m=${m} KiB is outside the supported browser range (${8 * p}–${ARGON2_MAX_MEMORY_KIB} KiB).`
    );
  }

  const saltBytes = decodePhcBase64(saltB64);
  if (!saltBytes || saltBytes.length < ARGON2_MIN_SALT_BYTES || saltBytes.length > ARGON2_MAX_SALT_BYTES) {
    throw new Error(
      `Invalid Argon2id salt in PHC string (must decode to ${ARGON2_MIN_SALT_BYTES}–${ARGON2_MAX_SALT_BYTES} bytes).`
    );
  }

  const hashBytes = decodePhcBase64(hashB64);
  if (!hashBytes || hashBytes.length < ARGON2_MIN_HASH_BYTES || hashBytes.length > ARGON2_MAX_HASH_BYTES) {
    throw new Error(
      `Invalid Argon2id digest in PHC string (must decode to ${ARGON2_MIN_HASH_BYTES}–${ARGON2_MAX_HASH_BYTES} bytes).`
    );
  }

  return {
    version,
    m,
    t,
    p,
    saltB64: encodePhcBase64(saltBytes),
    saltBytes,
    hashB64: encodePhcBase64(hashBytes),
    hashBytes,
  };
}

export interface ParsedBcryptPhc {
  variant: '2a' | '2b' | '2y';
  cost: number;
  saltPrefix: string; // e.g., "$2b$10$<22-char-salt>"
  saltPart: string; // 22-char OpenBSD bcrypt Base64 salt
  hashPart: string; // 31-char OpenBSD bcrypt Base64 digest
  fullHash: string;
}

const BCRYPT_HASH_PATTERN = /^\$(2[aby])\$(\d{2})\$([./A-Za-z0-9]{22})([./A-Za-z0-9]{31})$/;
const BCRYPT_SALT_PREFIX_PATTERN = /^\$(2[aby])\$(\d{2})\$([./A-Za-z0-9]{22})$/;
const BCRYPT_SALT_22_PATTERN = /^[./A-Za-z0-9]{22}$/;
const HEX_32_PATTERN = /^[0-9a-fA-F]{32}$/;

/**
 * Strictly parses a standard 60-character OpenBSD bcrypt hash string ($2a$, $2b$, or $2y$).
 */
export function parseBcryptPhc(raw: string): ParsedBcryptPhc {
  const trimmed = cleanPhcInput(raw);
  if (trimmed.startsWith('$2x$')) {
    throw new Error('Legacy $2x$ bcrypt hashes are not supported. Use $2a$, $2b$, or $2y$.');
  }
  const match = BCRYPT_HASH_PATTERN.exec(trimmed);
  if (!match) {
    throw new Error(
      'Invalid bcrypt hash string. Expected 60-character OpenBSD format ($2a$, $2b$, or $2y$, e.g., $2b$10$<22-char salt><31-char hash>).'
    );
  }

  const variant = match[1] as '2a' | '2b' | '2y';
  const cost = Number.parseInt(match[2], 10);
  const saltPart = match[3];
  const hashPart = match[4];

  if (cost < BCRYPT_MIN_COST || cost > 31) {
    throw new Error(`Invalid bcrypt cost factor (${cost}). Must be between 04 and 31.`);
  }
  if (cost > BCRYPT_MAX_BROWSER_COST) {
    throw new Error(
      `bcrypt cost factor ${cost} exceeds the browser safety limit (max ${BCRYPT_MAX_BROWSER_COST}) to prevent freezing this tab.`
    );
  }

  return {
    variant,
    cost,
    saltPrefix: `$${variant}$${match[2]}$${saltPart}`,
    saltPart,
    hashPart,
    fullHash: trimmed,
  };
}

/**
 * Validates an Argon2id salt input string as UTF-8 bytes (minimum 8 bytes per RFC 9106).
 */
export function validateArgon2SaltInput(rawSalt: string): Uint8Array {
  const saltBytes = utf8Encoder.encode(rawSalt);
  if (saltBytes.length < ARGON2_MIN_SALT_BYTES) {
    throw new Error(
      `Argon2id requires a salt of at least ${ARGON2_MIN_SALT_BYTES} bytes (currently ${saltBytes.length} ${saltBytes.length === 1 ? 'byte' : 'bytes'}). Enter a longer salt or click Generate Random.`
    );
  }
  if (saltBytes.length > ARGON2_MAX_SALT_BYTES) {
    throw new Error(
      `Argon2id salt exceeds the maximum supported length of ${ARGON2_MAX_SALT_BYTES} bytes.`
    );
  }
  return saltBytes;
}

/**
 * Normalizes a user-provided bcrypt salt input into a canonical 29-character `$2b$<cost>$<22-char>` salt prefix.
 * Accepts:
 * - A 22-character OpenBSD bcrypt Base64 salt (16 bytes)
 * - A 32-character hexadecimal salt (16 bytes)
 * - A 16-byte raw UTF-8 string
 * - A full 29-character `$2a$`/`$2b$`/`$2y$` salt prefix
 */
export function normalizeBcryptSaltInput(rawSalt: string, cost: number): string {
  if (!Number.isInteger(cost) || cost < BCRYPT_MIN_COST || cost > BCRYPT_MAX_BROWSER_COST) {
    throw new Error(`bcrypt cost must be between ${BCRYPT_MIN_COST} and ${BCRYPT_MAX_BROWSER_COST}.`);
  }
  const costStr = String(cost).padStart(2, '0');

  const trimmedSalt = rawSalt.trim();

  // 1. Full 29-char bcrypt salt prefix (preserve its 22-char salt, apply selected cost & $2b$)
  const prefixMatch = BCRYPT_SALT_PREFIX_PATTERN.exec(trimmedSalt);
  if (prefixMatch) {
    const decoded = bcrypt.decodeBase64(prefixMatch[3], 16);
    const canonical = bcrypt.encodeBase64(decoded, 16);
    return `$2b$${costStr}$${canonical}`;
  }

  // 2. Standard 22-char bcrypt Base64 salt
  if (BCRYPT_SALT_22_PATTERN.test(trimmedSalt)) {
    const decoded = bcrypt.decodeBase64(trimmedSalt, 16);
    const canonical = bcrypt.encodeBase64(decoded, 16);
    return `$2b$${costStr}$${canonical}`;
  }

  // 3. 32-char hexadecimal salt (16 raw bytes)
  if (HEX_32_PATTERN.test(trimmedSalt)) {
    const bytes = new Uint8Array(16);
    for (let i = 0; i < 16; i++) {
      bytes[i] = Number.parseInt(trimmedSalt.slice(i * 2, i * 2 + 2), 16);
    }
    return `$2b$${costStr}$${bcrypt.encodeBase64(bytes, 16)}`;
  }

  // 4. Exact 16-byte raw UTF-8 string
  const utf8Bytes = utf8Encoder.encode(rawSalt);
  if (utf8Bytes.length === 16) {
    return `$2b$${costStr}$${bcrypt.encodeBase64(utf8Bytes, 16)}`;
  }

  throw new Error(
    'bcrypt requires a 22-character bcrypt Base64 salt (16 bytes), a 32-character hex salt, a 16-byte UTF-8 salt, or click Generate Random.'
  );
}

/**
 * Checks whether a UTF-8 input string exceeds bcrypt's 72-byte truncation limit.
 */
export function willBcryptTruncate(text: string): boolean {
  if (text.length > 72) return true;
  return utf8Encoder.encode(text).byteLength > 72;
}

export type KdfProgressCallback = (percent: number) => void;

export interface KdfRunResult {
  hash: string;
  matched: boolean;
}

class KdfCancelledError extends Error {
  constructor() {
    super('KDF_CANCELLED');
  }
}

/**
 * Computes or verifies an Argon2id PHC hash string asynchronously with live progress updates.
 * When `expectedPhc` is provided, verification strictly uses the version, parameters, and salt
 * embedded inside `expectedPhc`.
 */
export async function runArgon2id(
  text: string,
  options: { salt: string; presetId: string; expectedPhc?: string | null },
  isCancelled: () => boolean = () => false,
  onProgress?: KdfProgressCallback
): Promise<KdfRunResult | null> {
  if (isCancelled()) return null;

  const passwordBytes = utf8Encoder.encode(text);
  let lastPercent = -1;
  const emitProgress = (ratio: number) => {
    if (isCancelled()) {
      throw new KdfCancelledError();
    }
    if (onProgress) {
      const percent = Math.max(0, Math.min(99, Math.floor(ratio * 100)));
      if (percent !== lastPercent) {
        lastPercent = percent;
        onProgress(percent);
      }
    }
  };

  try {
    const cleanedExpected = options.expectedPhc ? cleanPhcInput(options.expectedPhc) : '';
    if (cleanedExpected.length > 0) {
      const parsed = parseArgon2idPhc(cleanedExpected);
      const derived = await argon2idAsync(passwordBytes, parsed.saltBytes, {
        m: parsed.m,
        t: parsed.t,
        p: parsed.p,
        version: parsed.version,
        dkLen: parsed.hashBytes.length,
        asyncTick: 20,
        onProgress: emitProgress,
      });

      if (isCancelled()) return null;
      const matched = constantTimeEqualBytes(derived, parsed.hashBytes);
      const computedPhc = `$argon2id$v=${parsed.version}$m=${parsed.m},t=${parsed.t},p=${parsed.p}$${parsed.saltB64}$${encodePhcBase64(derived)}`;
      onProgress?.(100);
      return { hash: computedPhc, matched };
    }

    const preset = getArgon2Preset(options.presetId);
    const saltBytes = validateArgon2SaltInput(options.salt);
    const derived = await argon2idAsync(passwordBytes, saltBytes, {
      m: preset.m,
      t: preset.t,
      p: preset.p,
      version: 0x13,
      dkLen: preset.dkLen,
      asyncTick: 20,
      onProgress: emitProgress,
    });

    if (isCancelled()) return null;
    const phc = `$argon2id$v=19$m=${preset.m},t=${preset.t},p=${preset.p}$${encodePhcBase64(saltBytes)}$${encodePhcBase64(derived)}`;
    onProgress?.(100);
    return { hash: phc, matched: false };
  } catch (err) {
    if (err instanceof KdfCancelledError || isCancelled()) {
      return null;
    }
    throw err;
  }
}

function bcryptHashAsync(
  text: string,
  saltPrefix: string,
  isCancelled: () => boolean,
  onProgress?: KdfProgressCallback
): Promise<string | null> {
  return new Promise((resolve, reject) => {
    if (isCancelled()) {
      resolve(null);
      return;
    }
    let lastPercent = -1;
    bcrypt.hash(
      text,
      saltPrefix,
      (err, result) => {
        if (isCancelled()) {
          resolve(null);
          return;
        }
        if (err) {
          reject(err);
          return;
        }
        if (!result) {
          reject(new Error('bcrypt failed to generate a hash.'));
          return;
        }
        onProgress?.(100);
        resolve(result);
      },
      (ratio) => {
        if (isCancelled()) return;
        if (onProgress) {
          const percent = Math.max(0, Math.min(99, Math.floor(ratio * 100)));
          if (percent !== lastPercent) {
            lastPercent = percent;
            onProgress(percent);
          }
        }
      }
    );
  });
}

/**
 * Computes or verifies an OpenBSD bcrypt hash string asynchronously with live progress updates.
 * When `expectedPhc` is provided, verification strictly uses the variant ($2a$/$2b$/$2y$),
 * cost factor, and 22-character salt embedded inside `expectedPhc`.
 */
export async function runBcrypt(
  text: string,
  options: { salt: string; presetId: string; expectedPhc?: string | null },
  isCancelled: () => boolean = () => false,
  onProgress?: KdfProgressCallback
): Promise<KdfRunResult | null> {
  if (isCancelled()) return null;

  const cleanedExpected = options.expectedPhc ? cleanPhcInput(options.expectedPhc) : '';
  if (cleanedExpected.length > 0) {
    const parsed = parseBcryptPhc(cleanedExpected);
    const computed = await bcryptHashAsync(text, parsed.saltPrefix, isCancelled, onProgress);
    if (computed === null || isCancelled()) return null;

    // Compare version/cost prefix and 31-character digest in constant time
    const computedDigest = computed.slice(29);
    const matched =
      computed.slice(0, 7) === parsed.fullHash.slice(0, 7) &&
      constantTimeEqualStrings(computedDigest, parsed.hashPart);
    return { hash: computed, matched };
  }

  const preset = getBcryptPreset(options.presetId);
  const saltPrefix = normalizeBcryptSaltInput(options.salt, preset.cost);
  const computed = await bcryptHashAsync(text, saltPrefix, isCancelled, onProgress);
  if (computed === null || isCancelled()) return null;
  return { hash: computed, matched: false };
}
