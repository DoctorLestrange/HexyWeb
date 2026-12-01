# Changelog

All notable changes to **Hexy** will be documented in this file.

## [0.2.1] - 2026-11-30

### Fixed
- Hardened Argon2id PHC string parsing to reject malformed, duplicate, or unknown parameter keys strictly.
- Stripped invisible BOM and zero-width characters consistently when detecting, previewing, and verifying Argon2id and bcrypt PHC strings.
- Trimmed surrounding whitespace on 22-character bcrypt Base64 salts and added an O(1) fast path for bcrypt 72-byte truncation checks on large text inputs.
- Cleared stale `Error` and `Cancelled` progress states whenever inputs or KDF options are edited.
- Prevented saving unrelated Preferences (such as Uppercase Output or Logging) from resetting the currently selected algorithm when the default algorithm was unchanged.
- Reset HMAC secret key visibility to default on **Clear All** and restored keyboard focus cleanly to the parent modal when confirming **Clear Logs**.
- Synchronized page title, OpenGraph, Twitter Card, JSON-LD, `package.json`, and `README.md` descriptions with Text Mode, HMAC-SHA, Argon2id, and bcrypt support.

## [0.2.0] - 2026-11-30

### Added
- **Text Mode** (`Edit → Text Mode`): enter, paste, or load UTF-8 text files to hash and verify bare text directly across all 26 algorithms (including empty strings), with live UTF-8 byte count, binary/size guards, and line-ending normalization notice.
- **Argon2id & bcrypt (Text Mode Only)**: generate and verify RFC 9106 `$argon2id$v=19$...` and OpenBSD `$2a$` / `$2b$` / `$2y$` password hashes locally inside the Web Worker with Salt input, **Generate Random**, and OWASP cost/memory presets (hidden in File Mode and excluded from length-based Auto-Detect).
- **HMAC-SHA Keyed Hashing (Files & Text)**: added 10 explicit HMAC-SHA algorithms (`HMAC-SHA-1`, `HMAC-SHA-224`, `HMAC-SHA-256`, `HMAC-SHA-384`, `HMAC-SHA-512`, `HMAC-SHA-512/256`, `HMAC-SHA3-224`, `HMAC-SHA3-256`, `HMAC-SHA3-384`, `HMAC-SHA3-512`) with a contextual **Secret Key** field that appears only when an HMAC algorithm is selected (secret keys are never logged).

### Fixed
- Preserved exact leading/trailing whitespace and newlines when using the **Paste** button in Text Mode.
- Preserved verification status in the progress bar after copying or saving a hash, or when pasting from an empty clipboard.
- Prevented stacked top-level modal shortcuts and ensured open menu dropdowns dismiss immediately when opening a modal via keyboard shortcut.
- Ignored non-file drags so native text drag-and-drop works inside inputs and text areas without triggering the file-drop overlay.
- Scanned full loaded text files for embedded NUL bytes, aligned colon-hex preview validation with strict parser rules, and removed cleared log storage keys cleanly.

## [0.0.1] - 2026-11-26

### Added
- Support for 26 hash and checksum algorithms running 100% locally in the browser: `MD5`, `SHA-1`, `SHA-224`, `SHA-256`, `SHA-384`, `SHA-512`, `SHA-512/256`, `SHA3-224`, `SHA3-256`, `SHA3-384`, `SHA3-512`, `SHAKE128-256`, `SHAKE256-512`, `BLAKE2S-128`, `BLAKE2S-256`, `BLAKE2B-256`, `BLAKE2B-384`, `BLAKE2B-512`, `BLAKE3-256`, `ASCON-HASH256`, `RIPEMD160`, `WHIRLPOOL`, `SM3`, `CRC32`, `CRC32C`, and `ADLER32`.
- Automatic algorithm detection when *Select Hash Algorithm* is unchecked.
- Expected hash verification supporting hexadecimal (including uppercase, spaces, `0x` prefix, and colon-separated bytes) and Base64-encoded digests (standard or URL-safe, raw bytes or ASCII hex).
- Non-blocking streaming file hashing in a dedicated Web Worker (with automatic chunked main-thread fallback), live percentage progress, and instant cancellation.
- Top menu bar with **File** (*Open...*, *Save Hash...*, *Clear All*), **Edit** (*Preferences...*, *Logs...*), and **Help** (*How to Use*, *About Hexy*) menus and full keyboard navigation.
- Local browser preferences (`localStorage`) and persistent rotating activity logs with export and clear confirmation.
- Drag-and-drop file input, clipboard **Paste** / **Copy** actions, keyboard shortcuts, and two themes (**Dark Graphite** and **Light Off-White**).
- Comprehensive `node:test` verification suite covering all 26 algorithms, edge-case parsing, streaming chunks, preferences, and logging.
