import { hmac } from '@noble/hashes/hmac';
import { md5, sha1, ripemd160 } from '@noble/hashes/legacy';
import { sha224, sha256, sha384, sha512, sha512_256 } from '@noble/hashes/sha2';
import { sha3_224, sha3_256, sha3_384, sha3_512, shake128, shake256 } from '@noble/hashes/sha3';
import { blake2b, blake2s } from '@noble/hashes/blake2';
import { blake3 } from '@noble/hashes/blake3';
import { bytesToHex, type HashAlgorithm } from './hashUtils';
import {
  createAdler32Hasher,
  createAsconHash256Hasher,
  createCrc32Hasher,
  createCrc32cHasher,
  createSm3Hasher,
  createWhirlpoolHasher,
  type StreamingHasher,
} from './customAlgorithms';

/** Default chunk size for streaming file reads (512 KB — fast and responsive for progress/cancellation). */
export const STREAM_CHUNK_SIZE = 512 * 1024;

interface NobleHashInstance {
  update(buf: Uint8Array): unknown;
  digest(): Uint8Array;
}

function wrapNoble(instance: NobleHashInstance): StreamingHasher {
  return {
    update(chunk: Uint8Array) {
      instance.update(chunk);
    },
    digestHex() {
      return bytesToHex(instance.digest());
    },
  };
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/**
 * Generic RFC 2104 streaming HMAC construction for custom block-based hashes (SM3, WHIRLPOOL).
 */
function createCustomRfc2104Hmac(
  factory: () => StreamingHasher,
  blockLen: number,
  keyBytes: Uint8Array
): StreamingHasher {
  let k = keyBytes;
  if (k.length > blockLen) {
    const keyHasher = factory();
    keyHasher.update(k);
    k = hexToBytes(keyHasher.digestHex());
  }

  const ipad = new Uint8Array(blockLen);
  const opad = new Uint8Array(blockLen);
  for (let i = 0; i < blockLen; i++) {
    const kb = i < k.length ? k[i] : 0;
    ipad[i] = kb ^ 0x36;
    opad[i] = kb ^ 0x5c;
  }

  const inner = factory();
  inner.update(ipad);

  return {
    update(chunk: Uint8Array) {
      inner.update(chunk);
    },
    digestHex() {
      const innerDigest = hexToBytes(inner.digestHex());
      const outer = factory();
      outer.update(opad);
      outer.update(innerDigest);
      return outer.digestHex();
    },
  };
}

/**
 * Instantiates a fresh streaming hasher for any of Hexy's 26 supported algorithms.
 */
export function createStreamingHasher(algorithm: HashAlgorithm | string): StreamingHasher {
  const normalized = algorithm.trim().toUpperCase();
  switch (normalized) {
    case 'MD5':
      return wrapNoble(md5.create());
    case 'SHA-1':
      return wrapNoble(sha1.create());
    case 'SHA-224':
      return wrapNoble(sha224.create());
    case 'SHA-256':
      return wrapNoble(sha256.create());
    case 'SHA-384':
      return wrapNoble(sha384.create());
    case 'SHA-512':
      return wrapNoble(sha512.create());
    case 'SHA-512/256':
      return wrapNoble(sha512_256.create());
    case 'SHA3-224':
      return wrapNoble(sha3_224.create());
    case 'SHA3-256':
      return wrapNoble(sha3_256.create());
    case 'SHA3-384':
      return wrapNoble(sha3_384.create());
    case 'SHA3-512':
      return wrapNoble(sha3_512.create());
    case 'SHAKE128-256':
      return wrapNoble(shake128.create({ dkLen: 32 }));
    case 'SHAKE256-512':
      return wrapNoble(shake256.create({ dkLen: 64 }));
    case 'BLAKE2S-128':
      return wrapNoble(blake2s.create({ dkLen: 16 }));
    case 'BLAKE2S-256':
      return wrapNoble(blake2s.create({ dkLen: 32 }));
    case 'BLAKE2B-256':
      return wrapNoble(blake2b.create({ dkLen: 32 }));
    case 'BLAKE2B-384':
      return wrapNoble(blake2b.create({ dkLen: 48 }));
    case 'BLAKE2B-512':
      return wrapNoble(blake2b.create({ dkLen: 64 }));
    case 'BLAKE3-256':
      return wrapNoble(blake3.create({ dkLen: 32 }));
    case 'ASCON-HASH256':
      return createAsconHash256Hasher();
    case 'RIPEMD160':
      return wrapNoble(ripemd160.create());
    case 'WHIRLPOOL':
      return createWhirlpoolHasher();
    case 'SM3':
      return createSm3Hasher();
    case 'CRC32':
      return createCrc32Hasher();
    case 'CRC32C':
      return createCrc32cHasher();
    case 'ADLER32':
      return createAdler32Hasher();
    default:
      throw new Error(`Unsupported hash algorithm: ${algorithm}`);
  }
}

/**
 * Instantiates a streaming RFC 2104 HMAC hasher for supported cryptographic hash algorithms.
 * Accepts either explicit HMAC names (e.g., "HMAC-SHA-256") or base algorithm names (e.g., "SHA-256").
 */
export function createStreamingHmac(
  algorithm: HashAlgorithm | string,
  keyBytes: Uint8Array
): StreamingHasher {
  const trimmed = algorithm.trim().toUpperCase();
  const normalized = trimmed.startsWith('HMAC-') ? trimmed.slice(5) : trimmed;
  switch (normalized) {
    case 'MD5':
      return wrapNoble(hmac.create(md5, keyBytes));
    case 'SHA-1':
      return wrapNoble(hmac.create(sha1, keyBytes));
    case 'SHA-224':
      return wrapNoble(hmac.create(sha224, keyBytes));
    case 'SHA-256':
      return wrapNoble(hmac.create(sha256, keyBytes));
    case 'SHA-384':
      return wrapNoble(hmac.create(sha384, keyBytes));
    case 'SHA-512':
      return wrapNoble(hmac.create(sha512, keyBytes));
    case 'SHA-512/256':
      return wrapNoble(hmac.create(sha512_256, keyBytes));
    case 'SHA3-224':
      return wrapNoble(hmac.create(sha3_224, keyBytes));
    case 'SHA3-256':
      return wrapNoble(hmac.create(sha3_256, keyBytes));
    case 'SHA3-384':
      return wrapNoble(hmac.create(sha3_384, keyBytes));
    case 'SHA3-512':
      return wrapNoble(hmac.create(sha3_512, keyBytes));
    case 'RIPEMD160':
      return wrapNoble(hmac.create(ripemd160, keyBytes));
    case 'SM3':
      return createCustomRfc2104Hmac(createSm3Hasher, 64, keyBytes);
    case 'WHIRLPOOL':
      return createCustomRfc2104Hmac(createWhirlpoolHasher, 64, keyBytes);
    default:
      throw new Error(
        `HMAC is not supported for ${algorithm}. Choose an HMAC-SHA algorithm (such as HMAC-SHA-256 or HMAC-SHA-512).`
      );
  }
}

function resolveHasher(algorithm: string, hmacKeyBytes?: Uint8Array | null): StreamingHasher {
  const normalized = algorithm.trim().toUpperCase();
  if (normalized.startsWith('HMAC-')) {
    if (!hmacKeyBytes || hmacKeyBytes.length === 0) {
      throw new Error(`Please enter a Secret Key to compute ${normalized}.`);
    }
    return createStreamingHmac(normalized, hmacKeyBytes);
  }
  if (hmacKeyBytes && hmacKeyBytes.length > 0) {
    return createStreamingHmac(normalized, hmacKeyBytes);
  }
  return createStreamingHasher(normalized);
}

export type ProgressCallback = (bytesRead: number, totalBytes: number, percent: number) => void;

/**
 * Formats file-reading / hashing errors into clear user-facing messages.
 */
export function formatHashError(err: unknown): string {
  if (err instanceof DOMException && err.name === 'NotReadableError') {
    return 'Could not read the selected file (it may have been moved, modified, or deleted). Please select the file again.';
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return 'Hashing failed.';
}

/**
 * Streams a Blob/File in bounded chunks so large files never load completely into memory.
 * When `algorithm` is an HMAC algorithm (e.g., "HMAC-SHA-256") or `hmacKeyBytes` is non-empty,
 * computes RFC 2104 HMAC instead of an unkeyed hash.
 * Returns lowercase hex digest, or null if cancelled.
 */
export async function calculateBlobHash(
  blob: Blob,
  algorithm: HashAlgorithm | string,
  isCancelled: () => boolean = () => false,
  onProgress?: ProgressCallback,
  chunkSize: number = STREAM_CHUNK_SIZE,
  yieldBetweenChunks: boolean = false,
  hmacKeyBytes?: Uint8Array | null
): Promise<string | null> {
  if (isCancelled()) {
    return null;
  }

  const hasher = resolveHasher(algorithm, hmacKeyBytes);
  const totalBytes = blob.size;
  let offset = 0;
  let lastPercent = -1;

  if (totalBytes === 0) {
    if (onProgress) {
      onProgress(0, 0, 100);
    }
    return hasher.digestHex();
  }

  while (offset < totalBytes) {
    if (isCancelled()) {
      return null;
    }
    const end = Math.min(offset + chunkSize, totalBytes);
    const slice = blob.slice(offset, end);
    const buffer = await slice.arrayBuffer();
    if (isCancelled()) {
      return null;
    }
    hasher.update(new Uint8Array(buffer));
    offset = end;

    if (onProgress) {
      const percent = Math.max(0, Math.min(100, Math.floor((offset * 100) / totalBytes)));
      if (percent !== lastPercent) {
        lastPercent = percent;
        onProgress(offset, totalBytes, percent);
      }
    }

    if (yieldBetweenChunks && offset < totalBytes) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }

  if (isCancelled()) {
    return null;
  }
  if (onProgress && lastPercent !== 100) {
    onProgress(totalBytes, totalBytes, 100);
  }
  return hasher.digestHex();
}

/**
 * Synchronous streaming helper for Uint8Array inputs (useful in tests and small buffers).
 */
export function calculateBytesHash(
  data: Uint8Array,
  algorithm: HashAlgorithm | string,
  isCancelled: () => boolean = () => false,
  onProgress?: ProgressCallback,
  chunkSize: number = 256 * 1024,
  hmacKeyBytes?: Uint8Array | null
): string | null {
  if (isCancelled()) {
    return null;
  }

  const hasher = resolveHasher(algorithm, hmacKeyBytes);
  const totalBytes = data.length;

  if (totalBytes === 0) {
    if (onProgress) {
      onProgress(0, 0, 100);
    }
    return hasher.digestHex();
  }

  let offset = 0;
  let lastPercent = -1;

  while (offset < totalBytes) {
    if (isCancelled()) {
      return null;
    }
    const end = Math.min(offset + chunkSize, totalBytes);
    hasher.update(data.subarray(offset, end));
    offset = end;

    if (onProgress) {
      const percent = Math.max(0, Math.min(100, Math.floor((offset * 100) / totalBytes)));
      if (percent !== lastPercent) {
        lastPercent = percent;
        onProgress(offset, totalBytes, percent);
      }
    }
  }

  if (isCancelled()) {
    return null;
  }
  if (onProgress && lastPercent !== 100) {
    onProgress(totalBytes, totalBytes, 100);
  }
  return hasher.digestHex();
}
