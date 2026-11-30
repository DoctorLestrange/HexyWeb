import { formatFileSize } from './hashUtils';

export type InputMode = 'file' | 'text';

/**
 * Maximum file size accepted when loading a text file into the Text Mode editor.
 * Larger files should be hashed in File Mode using chunked streaming without DOM buffering.
 */
export const MAX_TEXT_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

const utf8Encoder = new TextEncoder();

export interface TextMetrics {
  chars: number;
  bytes: number;
}

export interface DecodedTextFile {
  text: string;
  normalizedLineEndings: boolean;
  strippedBom: boolean;
}

/**
 * Counts Unicode code points (scalar values) without allocating an intermediate array.
 */
export function countUnicodeChars(text: string): number {
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        i += 1;
      }
    }
    count += 1;
  }
  return count;
}

/**
 * Encodes a JavaScript string into raw UTF-8 bytes.
 */
export function encodeTextToUtf8Bytes(text: string): Uint8Array<ArrayBuffer> {
  return utf8Encoder.encode(text);
}

/**
 * Returns character count (Unicode code points) and exact UTF-8 byte length for `text`.
 */
export function measureUtf8Text(text: string): TextMetrics {
  if (!text) {
    return { chars: 0, bytes: 0 };
  }
  return {
    chars: countUnicodeChars(text),
    bytes: utf8Encoder.encode(text).byteLength,
  };
}

/**
 * Normalizes CRLF and lone CR line endings to LF so React state matches HTML <textarea> behavior.
 */
export function normalizeLineEndings(text: string): {
  text: string;
  normalizedLineEndings: boolean;
} {
  if (!text.includes('\r')) {
    return { text, normalizedLineEndings: false };
  }
  return {
    text: text.replace(/\r\n?/g, '\n'),
    normalizedLineEndings: true,
  };
}

/**
 * Validates and decodes raw bytes from a loaded file as UTF-8 plain text for Text Mode.
 * Throws a clear, actionable Error if the file exceeds the size limit, contains NUL bytes,
 * or is not valid UTF-8.
 */
export function decodeTextFileBytes(bytes: Uint8Array, fileName: string): DecodedTextFile {
  if (bytes.byteLength > MAX_TEXT_FILE_BYTES) {
    throw new Error(
      `"${fileName}" is too large for Text Mode (${formatFileSize(bytes.byteLength)}; limit is ${formatFileSize(MAX_TEXT_FILE_BYTES)}). ` +
        'Switch to File Mode via Edit → Text Mode to hash large files.'
    );
  }

  if (bytes.indexOf(0) !== -1) {
    throw new Error(
      `"${fileName}" appears to be a binary or non-UTF-8 file. ` +
        'Switch to File Mode via Edit → Text Mode to hash binary files.'
    );
  }

  const strippedBom =
    bytes.byteLength >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;

  let decoded: string;
  try {
    decoded = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    throw new Error(
      `"${fileName}" is not valid UTF-8 plain text. ` +
        'Switch to File Mode via Edit → Text Mode to hash its raw bytes.'
    );
  }

  const { text, normalizedLineEndings } = normalizeLineEndings(decoded);
  return {
    text,
    normalizedLineEndings,
    strippedBom,
  };
}
