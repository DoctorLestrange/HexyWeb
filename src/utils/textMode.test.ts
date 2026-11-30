import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_TEXT_FILE_BYTES,
  decodeTextFileBytes,
  encodeTextToUtf8Bytes,
  measureUtf8Text,
  normalizeLineEndings,
} from './textMode';
import { calculateBytesHash } from './hashEngine';

test('measureUtf8Text counts empty, ASCII, and multi-byte Unicode accurately', () => {
  assert.deepEqual(measureUtf8Text(''), { chars: 0, bytes: 0 });
  assert.deepEqual(measureUtf8Text('abc'), { chars: 3, bytes: 3 });
  // '😀' is 1 Unicode code point (2 UTF-16 code units), 4 UTF-8 bytes
  assert.deepEqual(measureUtf8Text('hi😀'), { chars: 3, bytes: 6 });
  // '日本語' is 3 code points, 9 UTF-8 bytes
  assert.deepEqual(measureUtf8Text('日本語'), { chars: 3, bytes: 9 });
});

test('encodeTextToUtf8Bytes hashes bare UTF-8 text identically to NIST test vectors', () => {
  assert.equal(
    calculateBytesHash(encodeTextToUtf8Bytes(''), 'SHA-256'),
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
  );
  assert.equal(
    calculateBytesHash(encodeTextToUtf8Bytes('abc'), 'SHA-256'),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
  );
  assert.equal(
    calculateBytesHash(encodeTextToUtf8Bytes('abc'), 'MD5'),
    '900150983cd24fb0d6963f7d28e17f72'
  );
});

test('normalizeLineEndings converts CRLF and CR to LF and reports whether changes occurred', () => {
  assert.deepEqual(normalizeLineEndings('line1\nline2'), {
    text: 'line1\nline2',
    normalizedLineEndings: false,
  });
  assert.deepEqual(normalizeLineEndings('line1\r\nline2\rline3'), {
    text: 'line1\nline2\nline3',
    normalizedLineEndings: true,
  });
});

test('decodeTextFileBytes decodes plain UTF-8, strips BOM, and normalizes CRLF', () => {
  const plain = new TextEncoder().encode('hello world\n');
  assert.deepEqual(decodeTextFileBytes(plain, 'plain.txt'), {
    text: 'hello world\n',
    normalizedLineEndings: false,
    strippedBom: false,
  });

  const bomBytes = new Uint8Array([0xef, 0xbb, 0xbf, 0x61, 0x0d, 0x0a, 0x62]);
  assert.deepEqual(decodeTextFileBytes(bomBytes, 'win-bom.txt'), {
    text: 'a\nb',
    normalizedLineEndings: true,
    strippedBom: true,
  });
});

test('decodeTextFileBytes rejects binary NUL bytes at any offset, invalid UTF-8, and oversized files', () => {
  const binaryWithNul = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
  assert.throws(
    () => decodeTextFileBytes(binaryWithNul, 'photo.png'),
    /binary or non-UTF-8 file/i
  );

  // NUL byte occurring past 8 KB must still be caught
  const lateNul = new Uint8Array(16_384);
  lateNul.fill(0x61); // 'a'
  lateNul[12_000] = 0x00;
  assert.throws(() => decodeTextFileBytes(lateNul, 'polyglot.bin'), /binary or non-UTF-8 file/i);

  // Empty 0-byte text file is valid UTF-8
  assert.deepEqual(decodeTextFileBytes(new Uint8Array(0), 'empty.txt'), {
    text: '',
    normalizedLineEndings: false,
    strippedBom: false,
  });

  const invalidUtf8 = new Uint8Array([0xff, 0xfe, 0xfd]);
  assert.throws(
    () => decodeTextFileBytes(invalidUtf8, 'bad.dat'),
    /not valid UTF-8 plain text/i
  );

  const oversized = new Uint8Array(MAX_TEXT_FILE_BYTES + 1);
  oversized.fill(0x61); // 'a'
  assert.throws(
    () => decodeTextFileBytes(oversized, 'huge.log'),
    /too large for Text Mode/i
  );
});
