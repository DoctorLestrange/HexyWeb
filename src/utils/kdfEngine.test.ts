import test from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import {
  ARGON2ID_PRESETS,
  BCRYPT_PRESETS,
  cleanPhcInput,
  detectPhcAlgorithm,
  encodePhcBase64,
  decodePhcBase64,
  generateRandomArgon2Salt,
  generateRandomBcryptSalt,
  normalizeBcryptSaltInput,
  parseArgon2idPhc,
  parseBcryptPhc,
  runArgon2id,
  runBcrypt,
  validateArgon2SaltInput,
  willBcryptTruncate,
} from './kdfEngine';

test('PHC Base64 encode/decode round-trips unpadded standard Base64 strictly', () => {
  const sample = new TextEncoder().encode('somesalt12345678');
  const encoded = encodePhcBase64(sample);
  assert.equal(encoded.includes('='), false, 'PHC Base64 must not contain padding');
  const decoded = decodePhcBase64(encoded);
  assert.deepEqual(decoded, sample);
  assert.equal(decodePhcBase64(''), null);
  assert.equal(decodePhcBase64('!invalid!'), null);
});

test('Argon2id generates valid PHC strings, verifies matching/mismatching passwords, and uses embedded PHC parameters', async () => {
  const percents: number[] = [];
  const generated = await runArgon2id(
    'correct horse battery staple',
    { salt: 'somesalt12345678', presetId: 'fast-dev' },
    () => false,
    (pct) => percents.push(pct)
  );

  assert.ok(generated);
  assert.equal(generated.matched, false);
  assert.match(generated.hash, /^\$argon2id\$v=19\$m=4096,t=2,p=1\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/);
  assert.equal(percents[percents.length - 1], 100);

  // Verify exact match even when different UI salt/preset are passed (embedded parameters MUST win)
  const verifiedMatch = await runArgon2id('correct horse battery staple', {
    salt: 'completely-different-salt',
    presetId: 'owasp-high',
    expectedPhc: generated.hash,
  });
  assert.ok(verifiedMatch);
  assert.equal(verifiedMatch.matched, true);
  assert.equal(verifiedMatch.hash, generated.hash);

  // Verify mismatch on wrong password
  const verifiedMismatch = await runArgon2id('wrong password', {
    salt: 'completely-different-salt',
    presetId: 'owasp-default',
    expectedPhc: generated.hash,
  });
  assert.ok(verifiedMismatch);
  assert.equal(verifiedMismatch.matched, false);
  assert.notEqual(verifiedMismatch.hash, generated.hash);
});

test('Argon2id PHC parser enforces format, version, and browser safety bounds', () => {
  assert.equal(detectPhcAlgorithm('$argon2id$v=19$m=4096,t=2,p=1$c29tZXNhbHQ$abcd1234'), 'ARGON2ID');
  assert.equal(detectPhcAlgorithm('$argon2i$v=19$m=4096,t=2,p=1$c29tZXNhbHQ$abcd1234'), 'UNSUPPORTED_ARGON2');
  assert.equal(detectPhcAlgorithm('$argon2d$v=19$m=4096,t=2,p=1$c29tZXNhbHQ$abcd1234'), 'UNSUPPORTED_ARGON2');
  assert.equal(detectPhcAlgorithm('$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy'), 'BCRYPT');
  assert.equal(detectPhcAlgorithm('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'), null);

  // Reject Argon2i/Argon2d explicitly
  assert.throws(
    () => parseArgon2idPhc('$argon2i$v=19$m=4096,t=2,p=1$c29tZXNhbHQ$c29tZWhhc2g'),
    /Argon2i or Argon2d/
  );

  // Reject excessive memory (> 512 MiB) to protect browser tabs
  assert.throws(
    () => parseArgon2idPhc('$argon2id$v=19$m=1048576,t=2,p=1$c29tZXNhbHQ$c29tZWhhc2g'),
    /outside the supported browser range/
  );

  // Reject malformed, unknown, or duplicate Argon2id parameters strictly
  assert.throws(
    () => parseArgon2idPhc('$argon2id$v=19$m=4096=2,t=2,p=1$c29tZXNhbHQ$c29tZWhhc2g'),
    /Invalid Argon2id parameter/
  );
  assert.throws(
    () => parseArgon2idPhc('$argon2id$v=19$m=4096,t=2,p=1,foo=99$c29tZXNhbHQ$c29tZWhhc2g'),
    /Unsupported Argon2id parameter/
  );
  assert.throws(
    () => parseArgon2idPhc('$argon2id$v=19$m=4096,m=8,t=2,p=1$c29tZXNhbHQ$c29tZWhhc2g'),
    /Duplicate Argon2id parameter/
  );

  // Strip invisible BOM and zero-width chars cleanly from pasted PHC strings
  assert.equal(cleanPhcInput('\uFEFF \u200B '), '');
  assert.equal(
    detectPhcAlgorithm('\uFEFF$argon2id$v=19$m=4096,t=2,p=1$c29tZXNhbHQ$c29tZWhhc2g\u200B'),
    'ARGON2ID'
  );
  assert.equal(
    detectPhcAlgorithm('\uFEFF$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy'),
    'BCRYPT'
  );
  const parsedWithBom = parseArgon2idPhc(
    '\uFEFF$argon2id$v=19$m=4096,t=2,p=1$c29tZXNhbHQ$c29tZWhhc2g\u200B'
  );
  assert.equal(parsedWithBom.m, 4096);
  assert.equal(parsedWithBom.t, 2);
  assert.equal(parsedWithBom.p, 1);

  // Reject short salt (< 8 bytes)
  assert.throws(() => validateArgon2SaltInput('short'), /at least 8 bytes/);

  // Random Argon2id salt satisfies >= 8 bytes and differs across calls
  const s1 = generateRandomArgon2Salt();
  const s2 = generateRandomArgon2Salt();
  assert.notEqual(s1, s2);
  assert.ok(validateArgon2SaltInput(s1).length >= 16);
});

test('bcrypt generates and verifies $2a$, $2b$, and $2y$ strings and supports custom salt formats', async () => {
  const randomSalt = generateRandomBcryptSalt();
  assert.equal(randomSalt.length, 22);

  // Generate with Fast / Dev preset (Cost 8)
  const generated = await runBcrypt('my-secret-passphrase', {
    salt: randomSalt,
    presetId: 'fast-dev',
  });
  assert.ok(generated);
  assert.equal(generated.matched, false);
  assert.match(generated.hash, /^\$2b\$08\$[./A-Za-z0-9]{53}$/);

  // Verify matching and mismatching $2b$ hash
  const match2b = await runBcrypt('my-secret-passphrase', {
    salt: '',
    presetId: 'owasp-default',
    expectedPhc: generated.hash,
  });
  assert.ok(match2b);
  assert.equal(match2b.matched, true);
  assert.equal(match2b.hash, generated.hash);

  const mismatch2b = await runBcrypt('wrong-passphrase', {
    salt: '',
    presetId: 'owasp-default',
    expectedPhc: generated.hash,
  });
  assert.ok(mismatch2b);
  assert.equal(mismatch2b.matched, false);

  // Verify $2a$ and $2y$ interoperability
  const fixedSalt = bcrypt.encodeBase64(new Uint8Array(16).fill(0x55), 16);
  for (const variant of ['2a', '2y'] as const) {
    const expected = bcrypt.hashSync('openbsd-vector', `$${variant}$04$${fixedSalt}`);
    const verified = await runBcrypt('openbsd-vector', {
      salt: '',
      presetId: 'owasp-default',
      expectedPhc: expected,
    });
    assert.ok(verified);
    assert.equal(verified.matched, true, `Failed verifying $${variant}$ hash`);
    assert.equal(verified.hash, expected);
  }

  // Salt normalization: 32-char hex, 16-byte UTF-8, 22-char bcrypt Base64, 29-char prefix
  const hexSaltPrefix = normalizeBcryptSaltInput('00112233445566778899aabbccddeeff', 10);
  assert.match(hexSaltPrefix, /^\$2b\$10\$[./A-Za-z0-9]{22}$/);

  const utf8SaltPrefix = normalizeBcryptSaltInput('1234567890123456', 10);
  assert.match(utf8SaltPrefix, /^\$2b\$10\$[./A-Za-z0-9]{22}$/);

  const prefixNormalized = normalizeBcryptSaltInput(`$2a$04$${fixedSalt}`, 11);
  assert.ok(prefixNormalized.startsWith('$2b$11$'));

  // Whitespace-padded 22-char bcrypt Base64 salt should normalize cleanly
  const padded22SaltPrefix = normalizeBcryptSaltInput(`  ${fixedSalt}  `, 10);
  assert.equal(padded22SaltPrefix, `$2b$10$${fixedSalt}`);

  // BOM-prefixed bcrypt hash verifies cleanly
  const bomBcrypt = await runBcrypt('my-secret-passphrase', {
    salt: '',
    presetId: 'owasp-default',
    expectedPhc: `\uFEFF${generated.hash}\u200B`,
  });
  assert.ok(bomBcrypt);
  assert.equal(bomBcrypt.matched, true);

  assert.throws(() => normalizeBcryptSaltInput('bad-salt', 10), /22-character bcrypt Base64 salt/);
  assert.throws(
    () => parseBcryptPhc(`$2b$20$${fixedSalt}${'A'.repeat(31)}`),
    /exceeds the browser safety limit/
  );
  assert.throws(() => parseBcryptPhc(`$2x$10$${fixedSalt}${'A'.repeat(31)}`), /Legacy \$2x\$/);

  // 72-byte truncation detection (ASCII, multi-byte UTF-8 boundary, and large O(1) input)
  assert.equal(willBcryptTruncate('a'.repeat(72)), false);
  assert.equal(willBcryptTruncate('a'.repeat(73)), true);
  assert.equal(willBcryptTruncate('😀'.repeat(18)), false); // 18 * 4 = 72 UTF-8 bytes
  assert.equal(willBcryptTruncate('😀'.repeat(19)), true); // 19 * 4 = 76 UTF-8 bytes
  assert.equal(willBcryptTruncate('a'.repeat(100_000)), true);

  // Presets sanity checks
  assert.ok(ARGON2ID_PRESETS.some((p) => p.id === 'owasp-default' && p.m === 19456 && p.t === 2));
  assert.ok(BCRYPT_PRESETS.some((p) => p.id === 'owasp-default' && p.cost === 10));
});
