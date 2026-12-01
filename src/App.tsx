import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardPaste,
  Copy,
  Download,
  Eye,
  EyeOff,
  File as FileIcon,
  FolderOpen,
  Hash,
  RotateCcw,
  ShieldCheck,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import {
  HMAC_ALGORITHMS,
  SUPPORTED_ALGORITHMS,
  TEXT_ONLY_ALGORITHMS,
  describeLengthMismatch,
  formatFileSize,
  formatHashForDisplay,
  getExpectedHexLength,
  getProbableHashAlgorithms,
  getProbableHmacAlgorithms,
  isHex,
  isHmacAlgorithm,
  isTextOnlyAlgorithm,
  parseExpectedHash,
  suggestSaveFileName,
  type AnyHashAlgorithm,
  type StandardOrHmacAlgorithm,
  type TextOnlyAlgorithm,
} from './utils/hashUtils';
import {
  DEFAULT_ARGON2ID_PRESET_ID,
  DEFAULT_BCRYPT_PRESET_ID,
  cleanPhcInput,
  detectPhcAlgorithm,
  generateRandomArgon2Salt,
  generateRandomBcryptSalt,
  getBcryptPreset,
  normalizeBcryptSaltInput,
  parseArgon2idPhc,
  parseBcryptPhc,
  validateArgon2SaltInput,
  willBcryptTruncate,
} from './utils/kdfEngine';
import {
  APP_VERSION,
  THEME_OPTIONS,
  loadPreferences,
  savePreferences,
  type AppTheme,
  type PreferencesData,
} from './utils/preferences';
import { AppLogger } from './utils/logger';
import { copyTextToClipboard, readTextFromClipboard, saveTextToFile } from './utils/browserIO';
import {
  MAX_TEXT_FILE_BYTES,
  decodeTextFileBytes,
  encodeTextToUtf8Bytes,
  measureUtf8Text,
  normalizeLineEndings,
  type InputMode,
} from './utils/textMode';
import type { HashWorkerInbound, HashWorkerOutbound } from './workers/hash.worker';
import { MenuBar } from './components/MenuBar';
import { KdfOptionsPanel } from './components/KdfOptionsPanel';
import { PreferencesModal } from './components/PreferencesModal';
import { LogsModal } from './components/LogsModal';
import { HelpModal } from './components/HelpModal';
import { AboutModal } from './components/AboutModal';
import { NoticeModal, type NoticeState } from './components/NoticeModal';

type ProgressTone = 'idle' | 'working' | 'match' | 'mismatch' | 'done' | 'error';

let hasLoggedAppStartup = false;

export function App() {
  const [preferences, setPreferences] = useState<PreferencesData>(() => loadPreferences());
  const loggerRef = useRef<AppLogger | null>(null);
  if (!loggerRef.current) {
    loggerRef.current = new AppLogger(preferences.loggingEnabled);
  }

  const [inputMode, setInputMode] = useState<InputMode>('file');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [textInput, setTextInput] = useState('');
  const [loadedTextFileName, setLoadedTextFileName] = useState<string | null>(null);
  const [expectedHashInput, setExpectedHashInput] = useState('');
  const [secretKey, setSecretKey] = useState('');
  const [showSecretKey, setShowSecretKey] = useState(true);
  const [selectAlgoEnabled, setSelectAlgoEnabled] = useState(true);
  const [selectedAlgorithm, setSelectedAlgorithm] = useState<AnyHashAlgorithm>(
    preferences.defaultAlgorithm
  );

  // Text-Mode-only Password KDF controls (separate state per KDF so switching preserves inputs)
  const [argon2Salt, setArgon2Salt] = useState('');
  const [argon2PresetId, setArgon2PresetId] = useState(DEFAULT_ARGON2ID_PRESET_ID);
  const [bcryptSalt, setBcryptSalt] = useState('');
  const [bcryptPresetId, setBcryptPresetId] = useState(DEFAULT_BCRYPT_PRESET_ID);

  const [rawCalculatedHash, setRawCalculatedHash] = useState('');
  const [lastCalculatedFileName, setLastCalculatedFileName] = useState<string | null>(null);
  const [lastCalculatedAlgo, setLastCalculatedAlgo] = useState<string | null>(null);

  const [isHashing, setIsHashing] = useState(false);
  const [progressPercent, setProgressPercent] = useState(0);
  const [progressLabel, setProgressLabel] = useState('Ready');
  const [progressTone, setProgressTone] = useState<ProgressTone>('idle');

  const [isDragOver, setIsDragOver] = useState(false);
  const [copiedBriefly, setCopiedBriefly] = useState(false);
  const [savedFeedback, setSavedFeedback] = useState<string | null>(null);
  const [inlineHint, setInlineHint] = useState<string | null>(null);
  const [textInlineHint, setTextInlineHint] = useState<string | null>(null);

  // Modals
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [logsOpen, setLogsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [notice, setNotice] = useState<NoticeState | null>(null);

  // Refs for worker, preferences, timers & DOM controls
  const preferencesRef = useRef(preferences);
  preferencesRef.current = preferences;
  const inputModeRef = useRef<InputMode>(inputMode);
  inputModeRef.current = inputMode;
  const lastFileModeAlgorithmRef = useRef<StandardOrHmacAlgorithm>(preferences.defaultAlgorithm);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textInputRef = useRef<HTMLTextAreaElement>(null);
  const expectedHashRef = useRef<HTMLInputElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeJobIdRef = useRef(0);
  const textLoadIdRef = useRef(0);
  const silentCancelRef = useRef(false);
  const dragDepthRef = useRef(0);
  const activeRunMetaRef = useRef<{
    sourceType: InputMode;
    logLabel: string;
    saveBaseName: string | null;
    algorithms: AnyHashAlgorithm[];
    expectedValue: string | null;
    fromBase64: boolean;
    isKdf: boolean;
  } | null>(null);

  const isMac = useMemo(() => {
    if (typeof navigator === 'undefined') return false;
    return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
  }, []);
  const shortcutLabel = isMac ? 'Cmd' : 'Ctrl';

  // Apply Dark Graphite / Light Off-White class to <html>
  useEffect(() => {
    const root = document.documentElement;
    if (preferences.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [preferences.theme]);

  // Log startup once per session (avoids React StrictMode double entry)
  useEffect(() => {
    if (!hasLoggedAppStartup) {
      hasLoggedAppStartup = true;
      loggerRef.current?.info(`Hexy started (version ${APP_VERSION})`);
    }
  }, []);

  // Clean up worker & timers on unmount
  useEffect(() => {
    return () => {
      activeJobIdRef.current += 1;
      workerRef.current?.terminate();
      workerRef.current = null;
      if (copiedTimerRef.current) {
        clearTimeout(copiedTimerRef.current);
        copiedTimerRef.current = null;
      }
      if (savedTimerRef.current) {
        clearTimeout(savedTimerRef.current);
        savedTimerRef.current = null;
      }
    };
  }, []);

  // Reset drag overlay cleanly if the user cancels a drag outside the window
  useEffect(() => {
    const clearDragState = () => {
      dragDepthRef.current = 0;
      setIsDragOver(false);
    };
    window.addEventListener('dragend', clearDragState);
    window.addEventListener('blur', clearDragState);
    return () => {
      window.removeEventListener('dragend', clearDragState);
      window.removeEventListener('blur', clearDragState);
    };
  }, []);

  const displayedCalculatedHash = useMemo(
    () => formatHashForDisplay(rawCalculatedHash, preferences.uppercaseOutput),
    [rawCalculatedHash, preferences.uppercaseOutput]
  );

  const textStats = useMemo(
    () => (inputMode === 'text' ? measureUtf8Text(textInput) : { chars: 0, bytes: 0 }),
    [inputMode, textInput]
  );

  const isKdfActive =
    inputMode === 'text' && selectAlgoEnabled && isTextOnlyAlgorithm(selectedAlgorithm);

  const isHmacSelected = selectAlgoEnabled && isHmacAlgorithm(selectedAlgorithm);

  const secretKeyBytesLength = useMemo(
    () => (isHmacSelected && secretKey.length > 0 ? encodeTextToUtf8Bytes(secretKey).byteLength : 0),
    [isHmacSelected, secretKey]
  );

  const bcryptTruncates = useMemo(
    () => (isKdfActive && selectedAlgorithm === 'BCRYPT' ? willBcryptTruncate(textInput) : false),
    [isKdfActive, selectedAlgorithm, textInput]
  );

  // Quiet live parser preview for Expected Hash (purely informational unboxed helper text)
  const expectedHashPreview = useMemo<{ text: string; tone: 'muted' | 'warning' } | null>(() => {
    const trimmed = cleanPhcInput(expectedHashInput);
    if (!trimmed) return null;

    const detectedPhc = detectPhcAlgorithm(trimmed);
    if (detectedPhc !== null) {
      if (inputMode === 'file') {
        return {
          text: 'Argon2id / bcrypt strings can only be verified in Text Mode (Edit → Text Mode).',
          tone: 'warning',
        };
      }
      if (!selectAlgoEnabled) {
        return {
          text: 'Password KDFs are excluded from Auto-Detect — check "Select Hash Algorithm" and pick ARGON2ID or BCRYPT.',
          tone: 'warning',
        };
      }
      if (detectedPhc === 'UNSUPPORTED_ARGON2') {
        return {
          text: 'Detected $argon2i$ or $argon2d$ string — Hexy supports Argon2id ($argon2id$...).',
          tone: 'warning',
        };
      }
      if (detectedPhc === 'ARGON2ID') {
        if (selectedAlgorithm !== 'ARGON2ID') {
          return {
            text: `Argon2id string detected — select ARGON2ID instead of ${selectedAlgorithm} to verify it.`,
            tone: 'warning',
          };
        }
        try {
          const parsed = parseArgon2idPhc(trimmed);
          const vNum = parsed.version === 0x13 ? 19 : 16;
          return {
            text: `Argon2id PHC string (v=${vNum}, m=${parsed.m} KiB, t=${parsed.t}, p=${parsed.p}) · Ready to verify`,
            tone: 'muted',
          };
        } catch (err) {
          return {
            text: err instanceof Error ? err.message : 'Invalid Argon2id PHC string.',
            tone: 'warning',
          };
        }
      }
      if (detectedPhc === 'BCRYPT') {
        if (selectedAlgorithm !== 'BCRYPT') {
          return {
            text: `bcrypt string detected — select BCRYPT instead of ${selectedAlgorithm} to verify it.`,
            tone: 'warning',
          };
        }
        try {
          const parsed = parseBcryptPhc(trimmed);
          return {
            text: `bcrypt hash ($${parsed.variant}$, cost ${parsed.cost}) · Ready to verify`,
            tone: 'muted',
          };
        } catch (err) {
          return {
            text: err instanceof Error ? err.message : 'Invalid bcrypt hash string.',
            tone: 'warning',
          };
        }
      }
    }

    if (isKdfActive) {
      return {
        text:
          selectedAlgorithm === 'ARGON2ID'
            ? 'Enter a standard $argon2id$v=19$m=...,t=...,p=...$<salt>$<hash> string to verify'
            : 'Enter a 60-character $2a$, $2b$, or $2y$ bcrypt hash string to verify',
        tone: 'warning',
      };
    }

    try {
      const parsed = parseExpectedHash(trimmed);
      if (!parsed) return null;
      const prefix = parsed.fromBase64
        ? `Base64 decoded to ${parsed.hexHash.length} hex chars`
        : `${parsed.hexHash.length} hex chars`;

      if (isHmacSelected) {
        const expectedLen = getExpectedHexLength(selectedAlgorithm);
        if (parsed.hexHash.length !== expectedLen) {
          const hmacMatches = getProbableHmacAlgorithms(parsed.hexHash);
          const hintMatches =
            hmacMatches.length > 0 ? hmacMatches : getProbableHashAlgorithms(parsed.hexHash);
          return {
            text: `${prefix} (${hintMatches.join(', ')}) — does not match selected ${selectedAlgorithm} (${expectedLen} hex chars)`,
            tone: 'warning',
          };
        }
        return {
          text: `${prefix} · Compatible with ${selectedAlgorithm}`,
          tone: 'muted',
        };
      }

      const matches = getProbableHashAlgorithms(parsed.hexHash);
      if (selectAlgoEnabled && !isTextOnlyAlgorithm(selectedAlgorithm)) {
        if (!(matches as readonly string[]).includes(selectedAlgorithm)) {
          const expectedLen = getExpectedHexLength(selectedAlgorithm);
          return {
            text: `${prefix} (${matches.join(', ')}) — does not match selected ${selectedAlgorithm} (${expectedLen} hex chars)`,
            tone: 'warning',
          };
        }
      }

      const countLabel =
        matches.length === 1
          ? matches[0]
          : `${matches.length} algorithms (${matches.slice(0, 3).join(', ')}${matches.length > 3 ? ', ...' : ''})`;

      return {
        text: `${prefix} · Compatible with ${countLabel}`,
        tone: 'muted',
      };
    } catch {
      const stripped = trimmed.replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\s+/g, '');
      const hexCandidate =
        stripped.startsWith('0x') || stripped.startsWith('0X')
          ? stripped.slice(2)
          : /^(?:[0-9a-fA-F]{2}:)+[0-9a-fA-F]{2}$/.test(stripped)
            ? stripped.replace(/:/g, '')
            : stripped;
      if (hexCandidate.length > 0 && isHex(hexCandidate)) {
        return {
          text: `${hexCandidate.length} hex chars — expected 8, 32, 40, 56, 64, 96, or 128`,
          tone: 'muted',
        };
      }
      return {
        text: `${stripped.length} characters entered — enter hexadecimal or Base64 hash`,
        tone: 'muted',
      };
    }
  }, [expectedHashInput, inputMode, isHmacSelected, isKdfActive, selectAlgoEnabled, selectedAlgorithm]);

  const resetResultDisplay = useCallback(() => {
    setRawCalculatedHash('');
    setLastCalculatedFileName(null);
    setLastCalculatedAlgo(null);
    setProgressPercent(0);
    setProgressLabel('Ready');
    setProgressTone('idle');
    if (copiedTimerRef.current) {
      clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = null;
    }
    if (savedTimerRef.current) {
      clearTimeout(savedTimerRef.current);
      savedTimerRef.current = null;
    }
    setCopiedBriefly(false);
    setSavedFeedback(null);
    setInlineHint(null);
    setTextInlineHint(null);
  }, []);

  const resetStaleResult = useCallback(() => {
    if (!isHashing && (rawCalculatedHash || progressLabel !== 'Ready')) {
      resetResultDisplay();
    }
  }, [isHashing, progressLabel, rawCalculatedHash, resetResultDisplay]);

  const terminateWorker = useCallback(() => {
    if (workerRef.current) {
      workerRef.current.terminate();
      workerRef.current = null;
    }
  }, []);

  const handleToggleInputMode = useCallback(() => {
    if (isHashing) return;
    textLoadIdRef.current += 1;
    const nextMode: InputMode = inputMode === 'file' ? 'text' : 'file';
    setInputMode(nextMode);
    // Password KDFs (Argon2id, bcrypt) are Text Mode only — safely revert when returning to File Mode
    if (nextMode === 'file' && isTextOnlyAlgorithm(selectedAlgorithm)) {
      setSelectedAlgorithm(lastFileModeAlgorithmRef.current);
    }
    resetResultDisplay();
  }, [inputMode, isHashing, resetResultDisplay, selectedAlgorithm]);

  const handleFileChosen = useCallback(
    (file: File | null) => {
      if (isHashing) return;
      setSelectedFile(file);
      resetResultDisplay();
    },
    [isHashing, resetResultDisplay]
  );

  const handleLoadTextFile = useCallback(
    async (file: File) => {
      if (isHashing) return;

      // Guard file size before buffering into memory so huge files never freeze or OOM the tab
      if (file.size > MAX_TEXT_FILE_BYTES) {
        const errMsg =
          `"${file.name}" is too large for Text Mode (${formatFileSize(file.size)}; limit is ${formatFileSize(MAX_TEXT_FILE_BYTES)}). ` +
          'Switch to File Mode via Edit → Text Mode to hash large files.';
        loggerRef.current?.error('Text file load rejected', new Error(errMsg));
        setNotice({
          variant: 'error',
          title: 'File Too Large for Text Mode',
          message: errMsg,
        });
        return;
      }

      const loadId = textLoadIdRef.current + 1;
      textLoadIdRef.current = loadId;

      try {
        const buffer = await file.arrayBuffer();
        if (loadId !== textLoadIdRef.current || inputModeRef.current !== 'text') {
          return;
        }
        const decoded = decodeTextFileBytes(new Uint8Array(buffer), file.name);
        setTextInput(decoded.text);
        setLoadedTextFileName(file.name);
        resetResultDisplay();

        const notices: string[] = [];
        if (decoded.strippedBom) notices.push('UTF-8 BOM removed');
        if (decoded.normalizedLineEndings) notices.push('CRLF line endings normalized to LF');
        if (notices.length > 0) {
          setTextInlineHint(`Loaded "${file.name}" (${notices.join('; ')}).`);
        }
      } catch (err) {
        if (loadId !== textLoadIdRef.current) return;
        const errMsg =
          err instanceof Error && err.message
            ? err.message
            : `Could not read "${file.name}" as UTF-8 text.`;
        loggerRef.current?.error('Text file load failed', err);
        setNotice({
          variant: 'error',
          title: 'Cannot Load Text File',
          message: errMsg,
        });
      }
    },
    [isHashing, resetResultDisplay]
  );

  const handlePasteTextInput = useCallback(async () => {
    if (isHashing) return;
    setTextInlineHint(null);
    // Preserve exact leading/trailing spaces and newlines in Text Mode so hashes match Ctrl+V identically
    const result = await readTextFromClipboard({ trim: false });
    if (result.status === 'ok') {
      const { text, normalizedLineEndings } = normalizeLineEndings(result.text);
      setTextInput(text);
      setLoadedTextFileName(null);
      resetResultDisplay();
      if (normalizedLineEndings) {
        setTextInlineHint('Pasted text (CRLF line endings normalized to LF).');
      }
      return;
    }
    if (result.status === 'empty') {
      setTextInlineHint('Clipboard is empty.');
      return;
    }
    textInputRef.current?.focus();
    setTextInlineHint(
      `Browser blocked direct clipboard read — press ${shortcutLabel}+V in the Text field.`
    );
  }, [isHashing, resetResultDisplay, shortcutLabel]);

  const openFilePicker = useCallback(() => {
    if (isHashing) return;
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  }, [isHashing]);

  const updateTheme = useCallback((nextTheme: AppTheme) => {
    setPreferences((prev) => {
      if (prev.theme === nextTheme) return prev;
      const updated = { ...prev, theme: nextTheme };
      savePreferences(updated);
      return updated;
    });
  }, []);

  const handleToggleTheme = useCallback(() => {
    updateTheme(preferences.theme === 'dark' ? 'light' : 'dark');
  }, [preferences.theme, updateTheme]);

  const handleSavePreferences = useCallback(
    (next: PreferencesData) => {
      const defaultAlgoChanged = next.defaultAlgorithm !== preferencesRef.current.defaultAlgorithm;
      setPreferences(next);
      savePreferences(next);
      loggerRef.current?.setEnabled(next.loggingEnabled);

      // Mirror Java Hexy: update active algorithm only when the default actually changed and workspace is idle/empty
      const hasInput = inputMode === 'file' ? Boolean(selectedFile) : textInput.length > 0;
      if (defaultAlgoChanged && !isHashing && !rawCalculatedHash && !hasInput) {
        lastFileModeAlgorithmRef.current = next.defaultAlgorithm;
        setSelectedAlgorithm(next.defaultAlgorithm);
      }
    },
    [inputMode, isHashing, rawCalculatedHash, selectedFile, textInput]
  );

  const handlePasteExpectedHash = useCallback(async () => {
    if (isHashing) return;
    setInlineHint(null);
    const result = await readTextFromClipboard({ trim: true });
    if (result.status === 'ok') {
      setExpectedHashInput(result.text);
      resetResultDisplay();
      return;
    }
    if (result.status === 'empty') {
      setInlineHint('Clipboard is empty.');
      return;
    }
    // Browser / iframe blocked navigator.clipboard.readText()
    expectedHashRef.current?.focus();
    setInlineHint(
      `Browser blocked direct clipboard read — press ${shortcutLabel}+V in the Expected Hash field.`
    );
  }, [isHashing, resetResultDisplay, shortcutLabel]);

  const handleCopyCalculatedHash = useCallback(async () => {
    if (!displayedCalculatedHash) return;
    const ok = await copyTextToClipboard(displayedCalculatedHash);
    if (ok) {
      setCopiedBriefly(true);
      if (copiedTimerRef.current) {
        clearTimeout(copiedTimerRef.current);
      }
      copiedTimerRef.current = setTimeout(() => {
        setCopiedBriefly(false);
        copiedTimerRef.current = null;
      }, 1800);
    } else {
      loggerRef.current?.error('Copy to clipboard failed', 'Clipboard access denied');
      setNotice({
        variant: 'error',
        title: 'Error',
        message: 'Could not copy hash to clipboard. Select the hash text and copy manually.',
      });
    }
  }, [displayedCalculatedHash]);

  const handleSaveHashToFile = useCallback(async () => {
    if (!displayedCalculatedHash) {
      setNotice({
        variant: 'info',
        title: 'Nothing to Save',
        message: 'Calculate a hash first before saving.',
      });
      return;
    }
    try {
      const suggested = suggestSaveFileName(lastCalculatedFileName, lastCalculatedAlgo);
      const savedName = await saveTextToFile(suggested, `${displayedCalculatedHash}\n`);
      if (savedName) {
        loggerRef.current?.hashSaved(savedName);
        setSavedFeedback(`Saved hash to ${savedName}`);
        if (savedTimerRef.current) {
          clearTimeout(savedTimerRef.current);
        }
        savedTimerRef.current = setTimeout(() => {
          setSavedFeedback(null);
          savedTimerRef.current = null;
        }, 2600);
      }
    } catch (err) {
      loggerRef.current?.error('Save hash failed', err);
      setNotice({
        variant: 'error',
        title: 'Error',
        message: err instanceof Error ? err.message : 'Failed to save hash to file.',
      });
    }
  }, [displayedCalculatedHash, lastCalculatedAlgo, lastCalculatedFileName]);

  const handleJobEvent = useCallback(
    (msg: HashWorkerOutbound, fallbackAlgo: AnyHashAlgorithm) => {
      if (msg.jobId !== activeJobIdRef.current) {
        return;
      }
      const meta = activeRunMetaRef.current;

      if (msg.type === 'progress') {
        setProgressPercent(msg.percent);
        const multi = (meta?.algorithms.length ?? 1) > 1;
        setProgressLabel(multi ? `${msg.algorithm}: ${msg.percent}%` : `${msg.percent}%`);
        return;
      }

      // Terminal states
      setIsHashing(false);
      terminateWorker();

      if (msg.type === 'cancelled') {
        setProgressPercent(0);
        setProgressLabel('Cancelled');
        setProgressTone('idle');
        setRawCalculatedHash('');
        setLastCalculatedFileName(null);
        setLastCalculatedAlgo(null);
        if (meta) {
          loggerRef.current?.cancelled(meta.logLabel);
        }
        if (!silentCancelRef.current) {
          setNotice({
            variant: 'info',
            title: 'Cancelled',
            message: 'Operation cancelled.',
          });
        }
        return;
      }

      if (msg.type === 'error') {
        setProgressPercent(0);
        setProgressLabel('Error');
        setProgressTone('error');
        setRawCalculatedHash('');
        setLastCalculatedFileName(null);
        setLastCalculatedAlgo(null);
        loggerRef.current?.error(
          `Hashing failed for ${meta?.logLabel ?? 'input'}`,
          new Error(msg.message)
        );
        setNotice({
          variant: 'error',
          title: 'Error',
          message: msg.message,
        });
        return;
      }

      if (msg.type === 'done') {
        const latestPrefs = preferencesRef.current;
        setProgressPercent(100);
        setRawCalculatedHash(msg.displayHash);
        setLastCalculatedFileName(meta?.saveBaseName ?? null);
        const resolvedAlgoLabel = msg.matched ? msg.matchedAlgo : msg.lastAlgo;
        setLastCalculatedAlgo(resolvedAlgoLabel ?? null);

        const formattedHash = formatHashForDisplay(msg.displayHash, latestPrefs.uppercaseOutput);

        if (meta?.expectedValue) {
          const formatNote = meta.fromBase64 ? ' (decoded from Base64)' : '';
          if (msg.matched && msg.matchedAlgo) {
            setProgressLabel(`Match (${msg.matchedAlgo})`);
            setProgressTone('match');
            loggerRef.current?.verificationSucceeded(meta.logLabel, msg.matchedAlgo, formattedHash);
            if (latestPrefs.showResultDialogs) {
              setNotice({
                variant: 'success',
                title: 'Verification Succeeded',
                message: `Your entered hash${formatNote} matches the calculated ${msg.matchedAlgo} hash.`,
              });
            }
          } else {
            setProgressLabel('Mismatch');
            setProgressTone('mismatch');
            const testedList = meta.algorithms.join(', ');
            loggerRef.current?.verificationFailed(
              meta.logLabel,
              testedList,
              formatHashForDisplay(meta.expectedValue, latestPrefs.uppercaseOutput),
              formattedHash
            );
            if (latestPrefs.showResultDialogs) {
              const lastLabel = msg.lastAlgo ?? fallbackAlgo;
              const tested =
                meta.algorithms.length > 1
                  ? `any of the matching algorithms (${testedList})`
                  : `the calculated ${lastLabel} hash`;
              const mismatchTail =
                meta.sourceType === 'text'
                  ? 'The text does not match the expected hash.'
                  : 'The file may be corrupted or modified.';
              setNotice({
                variant: 'warning',
                title: 'Verification Failed',
                message: `Your entered hash${formatNote} did not match ${tested}. ${mismatchTail}`,
              });
            }
          }
        } else {
          const doneAlgo = msg.lastAlgo ?? fallbackAlgo;
          setProgressLabel(`Done (${doneAlgo})`);
          setProgressTone('done');
          loggerRef.current?.hashCalculated(meta?.logLabel ?? 'input', doneAlgo, formattedHash);
        }
      }
    },
    [terminateWorker]
  );

  const runMainThreadFallback = useCallback(
    async (
      jobId: number,
      targetBlob: Blob,
      algorithms: StandardOrHmacAlgorithm[],
      expectedHex: string | null,
      fallbackAlgo: StandardOrHmacAlgorithm,
      hmacKeyBytes?: Uint8Array | null
    ) => {
      const isCancelled = () => activeJobIdRef.current !== jobId;
      let formatErrorFn: ((err: unknown) => string) | null = null;
      try {
        const engine = await import('./utils/hashEngine');
        formatErrorFn = engine.formatHashError;
        if (isCancelled()) return;

        let lastAlgo: StandardOrHmacAlgorithm | null = null;
        let lastHash = '';

        for (const algo of algorithms) {
          if (isCancelled()) return;

          handleJobEvent(
            {
              type: 'progress',
              jobId,
              algorithm: algo,
              percent: 0,
              bytesRead: 0,
              totalBytes: targetBlob.size,
            },
            fallbackAlgo
          );

          const hashResult = await engine.calculateBlobHash(
            targetBlob,
            algo,
            isCancelled,
            (bytesRead, totalBytes, percent) => {
              if (!isCancelled()) {
                handleJobEvent(
                  {
                    type: 'progress',
                    jobId,
                    algorithm: algo,
                    percent,
                    bytesRead,
                    totalBytes,
                  },
                  fallbackAlgo
                );
              }
            },
            engine.STREAM_CHUNK_SIZE,
            true,
            hmacKeyBytes
          );

          if (isCancelled() || hashResult === null) {
            return;
          }

          lastAlgo = algo;
          lastHash = hashResult;

          if (expectedHex && expectedHex.toLowerCase() === hashResult.toLowerCase()) {
            handleJobEvent(
              {
                type: 'done',
                jobId,
                matched: true,
                matchedAlgo: algo,
                lastAlgo: algo,
                displayHash: hashResult,
              },
              fallbackAlgo
            );
            return;
          }
        }

        handleJobEvent(
          {
            type: 'done',
            jobId,
            matched: false,
            matchedAlgo: null,
            lastAlgo,
            displayHash: lastHash,
          },
          fallbackAlgo
        );
      } catch (err) {
        if (isCancelled()) return;
        const message = formatErrorFn
          ? formatErrorFn(err)
          : err instanceof Error && err.message
            ? err.message
            : 'Hashing failed.';
        handleJobEvent(
          {
            type: 'error',
            jobId,
            message,
          },
          fallbackAlgo
        );
      }
    },
    [handleJobEvent]
  );

  const runMainThreadKdfFallback = useCallback(
    async (
      jobId: number,
      algorithm: TextOnlyAlgorithm,
      text: string,
      salt: string,
      presetId: string,
      expectedPhc: string | null
    ) => {
      const isCancelled = () => activeJobIdRef.current !== jobId;
      try {
        const kdf = await import('./utils/kdfEngine');
        if (isCancelled()) return;

        handleJobEvent(
          {
            type: 'progress',
            jobId,
            algorithm,
            percent: 0,
            bytesRead: 0,
            totalBytes: 100,
          },
          algorithm
        );

        const runner = algorithm === 'ARGON2ID' ? kdf.runArgon2id : kdf.runBcrypt;
        const result = await runner(
          text,
          { salt, presetId, expectedPhc },
          isCancelled,
          (percent) => {
            if (!isCancelled()) {
              handleJobEvent(
                {
                  type: 'progress',
                  jobId,
                  algorithm,
                  percent,
                  bytesRead: percent,
                  totalBytes: 100,
                },
                algorithm
              );
            }
          }
        );

        if (isCancelled() || result === null) {
          return;
        }

        handleJobEvent(
          {
            type: 'done',
            jobId,
            matched: result.matched,
            matchedAlgo: result.matched ? algorithm : null,
            lastAlgo: algorithm,
            displayHash: result.hash,
          },
          algorithm
        );
      } catch (err) {
        if (isCancelled()) return;
        const message = err instanceof Error && err.message ? err.message : 'KDF hashing failed.';
        handleJobEvent({ type: 'error', jobId, message }, algorithm);
      }
    },
    [handleJobEvent]
  );

  const handleCalculateAndVerify = useCallback(() => {
    if (isHashing) return;
    setInlineHint(null);
    setTextInlineHint(null);

    try {
      // Branch 1: Text-Mode-only Password KDFs (Argon2id & bcrypt)
      if (inputMode === 'text' && selectAlgoEnabled && isTextOnlyAlgorithm(selectedAlgorithm)) {
        const kdfAlgo: TextOnlyAlgorithm = selectedAlgorithm;
        const trimmedExpected = cleanPhcInput(expectedHashInput);
        const expectedPhc = trimmedExpected.length > 0 ? trimmedExpected : null;
        const presetId = kdfAlgo === 'ARGON2ID' ? argon2PresetId : bcryptPresetId;
        let resolvedSalt = kdfAlgo === 'ARGON2ID' ? argon2Salt : bcryptSalt;

        if (expectedPhc) {
          const detected = detectPhcAlgorithm(expectedPhc);
          if (kdfAlgo === 'ARGON2ID') {
            if (detected === 'BCRYPT') {
              throw new Error(
                'The entered hash is a bcrypt string, which is incompatible with ARGON2ID. Select BCRYPT to verify it.'
              );
            }
            parseArgon2idPhc(expectedPhc);
          } else {
            if (detected === 'ARGON2ID' || detected === 'UNSUPPORTED_ARGON2') {
              throw new Error(
                'The entered hash is an Argon2 string, which is incompatible with BCRYPT. Select ARGON2ID to verify it.'
              );
            }
            parseBcryptPhc(expectedPhc);
          }
        } else {
          // Generation mode: auto-generate a cryptographically random salt if blank, otherwise validate user salt
          if (resolvedSalt.length === 0) {
            if (kdfAlgo === 'ARGON2ID') {
              resolvedSalt = generateRandomArgon2Salt();
              setArgon2Salt(resolvedSalt);
            } else {
              resolvedSalt = generateRandomBcryptSalt();
              setBcryptSalt(resolvedSalt);
            }
          } else if (kdfAlgo === 'ARGON2ID') {
            validateArgon2SaltInput(resolvedSalt);
          } else {
            normalizeBcryptSaltInput(resolvedSalt, getBcryptPreset(presetId).cost);
          }
        }

        const utf8Bytes = encodeTextToUtf8Bytes(textInput);
        const logLabel = loadedTextFileName
          ? `${loadedTextFileName} (text)`
          : `Text input (${formatFileSize(utf8Bytes.byteLength)} UTF-8)`;
        const saveBaseName = loadedTextFileName ?? 'text';

        terminateWorker();
        const jobId = activeJobIdRef.current + 1;
        activeJobIdRef.current = jobId;
        silentCancelRef.current = false;

        activeRunMetaRef.current = {
          sourceType: 'text',
          logLabel,
          saveBaseName,
          algorithms: [kdfAlgo],
          expectedValue: expectedPhc,
          fromBase64: false,
          isKdf: true,
        };

        setRawCalculatedHash('');
        setLastCalculatedFileName(null);
        setLastCalculatedAlgo(null);
        setIsHashing(true);
        setProgressPercent(0);
        setProgressTone('working');
        setProgressLabel('0%');

        if (typeof Worker === 'undefined') {
          void runMainThreadKdfFallback(
            jobId,
            kdfAlgo,
            textInput,
            resolvedSalt,
            presetId,
            expectedPhc
          );
          return;
        }

        let worker: Worker;
        try {
          worker = new Worker(new URL('./workers/hash.worker.ts', import.meta.url), {
            type: 'module',
          });
        } catch {
          void runMainThreadKdfFallback(
            jobId,
            kdfAlgo,
            textInput,
            resolvedSalt,
            presetId,
            expectedPhc
          );
          return;
        }

        workerRef.current = worker;
        let workerStarted = false;

        worker.onmessage = (event: MessageEvent<HashWorkerOutbound>) => {
          workerStarted = true;
          handleJobEvent(event.data, kdfAlgo);
        };

        worker.onerror = (err) => {
          if (jobId !== activeJobIdRef.current) return;
          terminateWorker();
          if (!workerStarted) {
            err.preventDefault?.();
            void runMainThreadKdfFallback(
              jobId,
              kdfAlgo,
              textInput,
              resolvedSalt,
              presetId,
              expectedPhc
            );
            return;
          }
          const message = err.message || 'Hashing worker encountered an error.';
          handleJobEvent({ type: 'error', jobId, message }, kdfAlgo);
        };

        const startPayload: HashWorkerInbound = {
          type: 'start-kdf',
          jobId,
          algorithm: kdfAlgo,
          text: textInput,
          salt: resolvedSalt,
          presetId,
          expectedPhc,
        };
        worker.postMessage(startPayload);
        return;
      }

      // Branch 2: Standard File/Text Hashing & Keyed HMAC
      let targetBlob: Blob;
      let logLabel: string;
      let saveBaseName: string | null;

      if (inputMode === 'file') {
        if (!selectedFile) {
          throw new Error('Please select a file or drag and drop a file to hash.');
        }
        targetBlob = selectedFile;
        logLabel = selectedFile.name;
        saveBaseName = selectedFile.name;
      } else {
        const utf8Bytes = encodeTextToUtf8Bytes(textInput);
        targetBlob = new Blob([utf8Bytes]);
        logLabel = loadedTextFileName
          ? `${loadedTextFileName} (text)`
          : `Text input (${formatFileSize(utf8Bytes.byteLength)} UTF-8)`;
        saveBaseName = loadedTextFileName ?? 'text';
      }

      // Give clear, targeted errors if a PHC password string was pasted outside KDF selection
      const detectedPhc = detectPhcAlgorithm(expectedHashInput);
      if (detectedPhc !== null) {
        if (inputMode === 'file') {
          throw new Error(
            'Argon2id and bcrypt hashes can only be verified in Text Mode (switch via Edit → Text Mode).'
          );
        }
        if (!selectAlgoEnabled) {
          throw new Error(
            'Argon2id and bcrypt are excluded from Auto-Detect. Check "Select Hash Algorithm" and select ARGON2ID or BCRYPT.'
          );
        }
        if (detectedPhc === 'UNSUPPORTED_ARGON2') {
          throw new Error(
            'Detected an Argon2i or Argon2d hash string. Hexy supports Argon2id ($argon2id$...).'
          );
        }
        throw new Error(
          `The entered hash is a ${detectedPhc === 'ARGON2ID' ? 'Argon2id' : 'bcrypt'} string, which is incompatible with ${selectedAlgorithm}. Select ${detectedPhc} to verify it.`
        );
      }

      const parsedExpected = parseExpectedHash(expectedHashInput);

      if (!parsedExpected && !selectAlgoEnabled) {
        throw new Error(
          'Please select a hash algorithm, or enter an expected hash to auto-detect matching algorithms.'
        );
      }

      let hmacKeyBytes: Uint8Array | null = null;
      let algorithms: StandardOrHmacAlgorithm[];
      let currentAlgo: StandardOrHmacAlgorithm;

      if (selectAlgoEnabled) {
        if (isTextOnlyAlgorithm(selectedAlgorithm)) {
          throw new Error(
            `${selectedAlgorithm} is only available in Text Mode (Edit → Text Mode).`
          );
        }
        currentAlgo = selectedAlgorithm;
        if (isHmacAlgorithm(currentAlgo)) {
          if (secretKey.length === 0) {
            throw new Error(`Please enter a Secret Key to compute ${currentAlgo}.`);
          }
          hmacKeyBytes = encodeTextToUtf8Bytes(secretKey);
        }
        if (parsedExpected) {
          const expectedLen = getExpectedHexLength(currentAlgo);
          if (parsedExpected.hexHash.length !== expectedLen) {
            throw new Error(
              describeLengthMismatch(
                parsedExpected.hexHash,
                currentAlgo,
                parsedExpected.fromBase64
              )
            );
          }
        }
        algorithms = [currentAlgo];
      } else {
        algorithms = getProbableHashAlgorithms(parsedExpected!.hexHash);
        if (algorithms.length === 0) {
          throw new Error('No supported algorithm matches the entered hash length.');
        }
        currentAlgo = algorithms[0];
      }

      // Prepare hashing run
      terminateWorker();
      const jobId = activeJobIdRef.current + 1;
      activeJobIdRef.current = jobId;
      silentCancelRef.current = false;

      const expectedHex = parsedExpected ? parsedExpected.hexHash : null;
      const fromBase64 = Boolean(parsedExpected?.fromBase64);

      activeRunMetaRef.current = {
        sourceType: inputMode,
        logLabel,
        saveBaseName,
        algorithms,
        expectedValue: expectedHex,
        fromBase64,
        isKdf: false,
      };

      setRawCalculatedHash('');
      setLastCalculatedFileName(null);
      setLastCalculatedAlgo(null);
      setIsHashing(true);
      setProgressPercent(0);
      setProgressTone('working');
      setProgressLabel(fromBase64 ? 'Base64 decoded -> 0%' : '0%');

      if (typeof Worker === 'undefined') {
        void runMainThreadFallback(
          jobId,
          targetBlob,
          algorithms,
          expectedHex,
          currentAlgo,
          hmacKeyBytes
        );
        return;
      }

      let worker: Worker;
      try {
        worker = new Worker(new URL('./workers/hash.worker.ts', import.meta.url), {
          type: 'module',
        });
      } catch {
        void runMainThreadFallback(
          jobId,
          targetBlob,
          algorithms,
          expectedHex,
          currentAlgo,
          hmacKeyBytes
        );
        return;
      }

      workerRef.current = worker;
      let workerStarted = false;

      worker.onmessage = (event: MessageEvent<HashWorkerOutbound>) => {
        workerStarted = true;
        handleJobEvent(event.data, currentAlgo);
      };

      worker.onerror = (err) => {
        if (jobId !== activeJobIdRef.current) return;
        terminateWorker();
        if (!workerStarted) {
          // Module worker blocked or failed to initialize (e.g., strict CSP/older browser) -> fall back transparently
          err.preventDefault?.();
          void runMainThreadFallback(
            jobId,
            targetBlob,
            algorithms,
            expectedHex,
            currentAlgo,
            hmacKeyBytes
          );
          return;
        }
        const message = err.message || 'Hashing worker encountered an error.';
        handleJobEvent({ type: 'error', jobId, message }, currentAlgo);
      };

      const startPayload: HashWorkerInbound = {
        type: 'start',
        jobId,
        file: targetBlob,
        algorithms,
        expectedHex,
        hmacKeyBytes,
      };
      worker.postMessage(startPayload);
    } catch (err) {
      loggerRef.current?.error('Validation failed', err);
      setNotice({
        variant: 'error',
        title: 'Error',
        message: err instanceof Error ? err.message : 'Validation failed.',
      });
    }
  }, [
    argon2PresetId,
    argon2Salt,
    bcryptPresetId,
    bcryptSalt,
    expectedHashInput,
    handleJobEvent,
    inputMode,
    isHashing,
    loadedTextFileName,
    runMainThreadFallback,
    runMainThreadKdfFallback,
    secretKey,
    selectAlgoEnabled,
    selectedAlgorithm,
    selectedFile,
    terminateWorker,
    textInput,
  ]);

  const handleCancel = useCallback(() => {
    if (!isHashing) {
      resetResultDisplay();
      return;
    }
    silentCancelRef.current = false;
    setProgressLabel('Cancelling...');
    const jobId = activeJobIdRef.current;
    // Invalidate current job & terminate worker immediately for instant cancellation even on large files
    activeJobIdRef.current += 1;
    terminateWorker();
    setIsHashing(false);
    setProgressPercent(0);
    setProgressLabel('Cancelled');
    setProgressTone('idle');
    setRawCalculatedHash('');
    setLastCalculatedFileName(null);
    setLastCalculatedAlgo(null);
    const meta = activeRunMetaRef.current;
    if (meta && jobId > 0) {
      loggerRef.current?.cancelled(meta.logLabel);
    }
    setNotice({
      variant: 'info',
      title: 'Cancelled',
      message: 'Operation cancelled.',
    });
  }, [isHashing, resetResultDisplay, terminateWorker]);

  const handleClearAll = useCallback(() => {
    textLoadIdRef.current += 1;
    if (isHashing) {
      silentCancelRef.current = true;
      activeJobIdRef.current += 1;
      terminateWorker();
      setIsHashing(false);
      if (activeRunMetaRef.current) {
        loggerRef.current?.cancelled(activeRunMetaRef.current.logLabel);
      }
    }
    setSelectedFile(null);
    setTextInput('');
    setLoadedTextFileName(null);
    setExpectedHashInput('');
    setSecretKey('');
    setShowSecretKey(true);
    setArgon2Salt('');
    setArgon2PresetId(DEFAULT_ARGON2ID_PRESET_ID);
    setBcryptSalt('');
    setBcryptPresetId(DEFAULT_BCRYPT_PRESET_ID);
    setSelectAlgoEnabled(true);
    lastFileModeAlgorithmRef.current = preferences.defaultAlgorithm;
    setSelectedAlgorithm(preferences.defaultAlgorithm);
    resetResultDisplay();
  }, [isHashing, preferences.defaultAlgorithm, resetResultDisplay, terminateWorker]);

  // Global keyboard shortcuts mirroring Java Hexy (Ctrl/Cmd+O, S, ,, L, F1, Enter)
  const anyModalOpen = prefsOpen || logsOpen || helpOpen || aboutOpen || Boolean(notice);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const mod = isMac ? e.metaKey : e.ctrlKey;

      if (e.key === 'F1') {
        e.preventDefault();
        if (!anyModalOpen) setHelpOpen(true);
        return;
      }

      if (mod && !e.shiftKey && !e.altKey) {
        const lower = e.key.toLowerCase();
        if (lower === 'o') {
          e.preventDefault();
          if (!anyModalOpen) openFilePicker();
          return;
        }
        if (lower === 's') {
          e.preventDefault();
          if (!anyModalOpen && displayedCalculatedHash && !isHashing) {
            void handleSaveHashToFile();
          }
          return;
        }
        if (e.key === ',') {
          e.preventDefault();
          if (!anyModalOpen) setPrefsOpen(true);
          return;
        }
        if (lower === 'l') {
          e.preventDefault();
          if (!anyModalOpen) setLogsOpen(true);
          return;
        }
        if (e.key === 'Enter') {
          e.preventDefault();
          if (!anyModalOpen && !isHashing) {
            handleCalculateAndVerify();
          }
          return;
        }
      }

      if (e.key === 'Enter' && !mod && !anyModalOpen && !isHashing) {
        const target = e.target as HTMLElement | null;
        const tag = target?.tagName;
        const role = target?.getAttribute?.('role');
        // Let buttons, links, selects, menus, and textareas handle Enter natively
        if (
          tag !== 'BUTTON' &&
          tag !== 'A' &&
          tag !== 'TEXTAREA' &&
          tag !== 'SELECT' &&
          role !== 'menuitem' &&
          role !== 'menuitemcheckbox' &&
          !target?.isContentEditable
        ) {
          e.preventDefault();
          handleCalculateAndVerify();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    anyModalOpen,
    displayedCalculatedHash,
    handleCalculateAndVerify,
    handleSaveHashToFile,
    isHashing,
    isMac,
    openFilePicker,
  ]);

  const hasFileTransfer = (dataTransfer: DataTransfer | null): boolean =>
    Boolean(dataTransfer && Array.from(dataTransfer.types ?? []).includes('Files'));

  // Window-wide Drag and Drop support for files only (never interferes with native text drag-and-drop)
  const handleDragEnter = (e: React.DragEvent) => {
    if (!hasFileTransfer(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    if (isHashing || anyModalOpen) return;
    dragDepthRef.current += 1;
    setIsDragOver(true);
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (!hasFileTransfer(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    if (isHashing || anyModalOpen) {
      e.dataTransfer.dropEffect = 'none';
      return;
    }
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!hasFileTransfer(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragOver(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    if (!hasFileTransfer(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragOver(false);
    if (isHashing || anyModalOpen) return;

    const items = e.dataTransfer.items;
    if (items && items.length > 0) {
      const firstItem = items[0];
      const entry =
        typeof firstItem.webkitGetAsEntry === 'function' ? firstItem.webkitGetAsEntry() : null;
      if (entry && entry.isDirectory) {
        const errMsg = `The dropped item "${entry.name}" is a folder, not a regular file.`;
        loggerRef.current?.error('File drop rejected', new Error(errMsg));
        setNotice({
          variant: 'error',
          title: 'Error',
          message: errMsg,
        });
        return;
      }
    }

    const files = e.dataTransfer.files;
    const file = files?.[0];
    if (file) {
      if (inputMode === 'text') {
        void handleLoadTextFile(file);
        if (files.length > 1) {
          setTextInlineHint(`Multiple files dropped — loading "${file.name}" as text.`);
        }
      } else {
        handleFileChosen(file);
        if (files.length > 1) {
          setInlineHint(
            `Multiple files dropped — loaded "${file.name}" (Hexy hashes one file at a time).`
          );
        }
      }
    }
  };

  const progressBarFillClass = useMemo(() => {
    switch (progressTone) {
      case 'match':
        return 'bg-[var(--success)]';
      case 'mismatch':
        return 'bg-[var(--warning)]';
      case 'error':
        return 'bg-[var(--danger)]';
      case 'done':
      case 'working':
      default:
        return 'bg-[var(--accent)]';
    }
  }, [progressTone]);

  const progressTextClass = useMemo(() => {
    if (progressTone === 'working' && progressPercent > 52) {
      return 'text-white';
    }
    if (progressTone === 'match') return 'text-[var(--success)]';
    if (progressTone === 'mismatch') return 'text-[var(--warning)]';
    if (progressTone === 'error') return 'text-[var(--danger)]';
    return 'text-[var(--text-primary)]';
  }, [progressPercent, progressTone]);

  return (
    <div
      className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Hidden native file input */}
      <input
        ref={fileInputRef}
        type="file"
        aria-label={inputMode === 'text' ? 'Load text file' : 'Select file to hash'}
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0] ?? null;
          if (file) {
            if (inputMode === 'text') {
              void handleLoadTextFile(file);
            } else {
              handleFileChosen(file);
            }
          }
        }}
      />

      {/* Top Navigation & Menu Bar */}
      <MenuBar
        theme={preferences.theme}
        inputMode={inputMode}
        isHashing={isHashing}
        isModalOpen={anyModalOpen}
        canSaveHash={Boolean(displayedCalculatedHash)}
        shortcutLabel={shortcutLabel}
        onToggleTheme={handleToggleTheme}
        onToggleInputMode={handleToggleInputMode}
        onOpenFile={openFilePicker}
        onSaveHash={() => void handleSaveHashToFile()}
        onClearAll={handleClearAll}
        onOpenPreferences={() => setPrefsOpen(true)}
        onOpenLogs={() => setLogsOpen(true)}
        onOpenHelp={() => setHelpOpen(true)}
        onOpenAbout={() => setAboutOpen(true)}
      />

      {/* Drag-and-drop full-window overlay */}
      {isDragOver && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-6 pointer-events-none"
        >
          <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-[var(--accent)] bg-[var(--bg-surface)] px-12 py-10 shadow-[var(--shadow-popover)]">
            <Upload className="h-9 w-9 text-[var(--accent)]" />
            <p className="text-base font-semibold text-[var(--text-primary)]">
              {inputMode === 'text'
                ? 'Drop a text file to load its text'
                : 'Drop file anywhere to hash locally'}
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              {inputMode === 'text'
                ? 'Decoded locally as UTF-8 — never uploaded'
                : 'Processed strictly in your browser — never uploaded'}
            </p>
          </div>
        </div>
      )}

      {/* Main Centered Utility Workspace */}
      <main className="flex-1 flex flex-col items-center justify-center px-3 sm:px-6 py-8 sm:py-12">
        <div className="w-full max-w-[960px] space-y-5">
          {/* Quiet heading lockup */}
          <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1 px-1">
            <h1 className="text-2xl sm:text-[26px] font-bold tracking-tight text-[var(--text-primary)]">
              {inputMode === 'text'
                ? 'Text Hash & Integrity Verifier'
                : 'File Hash & Integrity Verifier'}
            </h1>
            <p className="text-xs text-[var(--text-muted)]">
              {inputMode === 'text'
                ? 'Private browser engine · 26 hashes + 10 HMAC-SHA · Argon2id & bcrypt'
                : 'Private browser engine · 26 hashes + 10 HMAC-SHA · Streaming chunks'}
            </p>
          </div>

          {/* Primary Single-Elevation Utility Surface */}
          <section
            aria-label="Hash calculator and verifier"
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 sm:p-8 space-y-5"
          >
            {/* Row 1: File selection OR Bare Text input */}
            {inputMode === 'file' ? (
              <div className="grid grid-cols-1 sm:grid-cols-[132px_1fr_auto] items-center gap-2.5 sm:gap-3">
                <label
                  htmlFor="hexy-file-trigger"
                  className="text-sm font-medium text-[var(--text-secondary)]"
                >
                  File
                </label>

                <div className="relative flex items-center min-w-0">
                  <button
                    id="hexy-file-trigger"
                    type="button"
                    disabled={isHashing}
                    onClick={openFilePicker}
                    className={`h-11 w-full flex items-center justify-between gap-3 rounded-lg border px-3.5 text-left text-sm transition-colors min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:opacity-55 disabled:pointer-events-none ${
                      selectedFile
                        ? 'border-[var(--border-strong)] bg-[var(--bg-inset)] text-[var(--text-primary)]'
                        : 'border-dashed border-[var(--border-strong)] bg-[var(--bg-inset)] text-[var(--text-muted)] hover:border-[var(--accent)] hover:text-[var(--text-secondary)]'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <FileIcon
                        className="h-4 w-4 shrink-0 text-[var(--text-muted)]"
                        aria-hidden="true"
                      />
                      <span className="truncate">
                        {selectedFile
                          ? selectedFile.name
                          : 'Select a file or drag and drop anywhere...'}
                      </span>
                    </span>

                    {selectedFile && (
                      <span className="font-mono text-xs text-[var(--text-muted)] whitespace-nowrap shrink-0 tabular-nums pr-7">
                        {formatFileSize(selectedFile.size)}
                      </span>
                    )}
                  </button>

                  {selectedFile && !isHashing && (
                    <button
                      type="button"
                      aria-label="Clear selected file"
                      onClick={() => handleFileChosen(null)}
                      className="absolute right-2 inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  disabled={isHashing}
                  onClick={openFilePicker}
                  title="Choose a file to hash"
                  className="inline-flex h-11 sm:w-40 items-center justify-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-4 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50 disabled:pointer-events-none transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  <FolderOpen
                    className="h-4 w-4 text-[var(--text-secondary)]"
                    aria-hidden="true"
                  />
                  Browse
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-[132px_1fr_auto] items-start gap-2.5 sm:gap-3">
                <label
                  htmlFor="text-mode-input"
                  className="text-sm font-medium text-[var(--text-secondary)] sm:pt-2.5"
                >
                  Text
                </label>

                <div className="min-w-0 space-y-1.5">
                  <div className="relative min-w-0">
                    <textarea
                      ref={textInputRef}
                      id="text-mode-input"
                      spellCheck={false}
                      disabled={isHashing}
                      value={textInput}
                      onChange={(e) => {
                        setTextInput(e.target.value);
                        setLoadedTextFileName(null);
                        setTextInlineHint(null);
                        resetStaleResult();
                      }}
                      placeholder={`Enter or paste text to hash as UTF-8, or load/drop a text file... (${shortcutLabel}+Enter to calculate)`}
                      className="h-24 min-h-[96px] w-full resize-y rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-inset)] pl-3.5 pr-10 py-2.5 font-mono text-[13px] leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/30 disabled:opacity-55 transition-colors block"
                    />
                    {textInput.length > 0 && !isHashing && (
                      <button
                        type="button"
                        aria-label="Clear text input"
                        onClick={() => {
                          setTextInput('');
                          setLoadedTextFileName(null);
                          setTextInlineHint(null);
                          resetStaleResult();
                        }}
                        className="absolute right-2 top-2 inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-[var(--text-muted)]">
                    <span className="font-mono tabular-nums">
                      {loadedTextFileName ? `Loaded from ${loadedTextFileName} · ` : ''}
                      {textStats.chars.toLocaleString()} {textStats.chars === 1 ? 'char' : 'chars'} ·{' '}
                      {formatFileSize(textStats.bytes)} (UTF-8)
                    </span>
                    {textInlineHint && <span>{textInlineHint}</span>}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-1 gap-2 sm:w-40 shrink-0">
                  <button
                    type="button"
                    disabled={isHashing}
                    onClick={() => void handlePasteTextInput()}
                    title="Paste text from clipboard"
                    className="inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-4 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50 disabled:pointer-events-none transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  >
                    <ClipboardPaste
                      className="h-4 w-4 text-[var(--text-secondary)]"
                      aria-hidden="true"
                    />
                    Paste
                  </button>
                  <button
                    type="button"
                    disabled={isHashing}
                    onClick={openFilePicker}
                    title="Load plain text from a file"
                    className="inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-4 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50 disabled:pointer-events-none transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  >
                    <FolderOpen
                      className="h-4 w-4 text-[var(--text-secondary)]"
                      aria-hidden="true"
                    />
                    Load File
                  </button>
                </div>
              </div>
            )}

            {/* Row 2: Expected Hash */}
            <div className="space-y-1.5">
              <div className="grid grid-cols-1 sm:grid-cols-[132px_1fr_auto] items-center gap-2.5 sm:gap-3">
                <label
                  htmlFor="expected-hash-input"
                  className="text-sm font-medium text-[var(--text-secondary)]"
                >
                  Expected Hash
                </label>

                <div className="relative min-w-0">
                  <input
                    ref={expectedHashRef}
                    id="expected-hash-input"
                    type="text"
                    spellCheck={false}
                    autoComplete="off"
                    disabled={isHashing}
                    value={expectedHashInput}
                    onChange={(e) => {
                      setExpectedHashInput(e.target.value);
                      setInlineHint(null);
                      resetStaleResult();
                    }}
                    placeholder={
                      isKdfActive
                        ? selectedAlgorithm === 'ARGON2ID'
                          ? 'Optional: paste $argon2id$v=19$... PHC string to verify...'
                          : 'Optional: paste $2a$, $2b$, or $2y$ bcrypt string to verify...'
                        : 'Optional: paste hex or Base64 hash to verify...'
                    }
                    className="h-11 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-inset)] pl-3.5 pr-9 font-mono text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/30 disabled:opacity-55 transition-colors"
                  />
                  {expectedHashInput && !isHashing && (
                    <button
                      type="button"
                      aria-label="Clear expected hash"
                      onClick={() => {
                        setExpectedHashInput('');
                        setInlineHint(null);
                        resetStaleResult();
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  disabled={isHashing}
                  onClick={() => void handlePasteExpectedHash()}
                  title="Paste expected hash from clipboard"
                  className="inline-flex h-11 sm:w-40 items-center justify-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-4 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50 disabled:pointer-events-none transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  <ClipboardPaste
                    className="h-4 w-4 text-[var(--text-secondary)]"
                    aria-hidden="true"
                  />
                  Paste
                </button>
              </div>

              {(inlineHint || expectedHashPreview) && (
                <div
                  className={`sm:pl-[144px] text-xs ${
                    !inlineHint && expectedHashPreview?.tone === 'warning'
                      ? 'text-[var(--warning)]'
                      : 'text-[var(--text-muted)]'
                  }`}
                >
                  {inlineHint ?? expectedHashPreview?.text}
                </div>
              )}
            </div>

            {/* Row 3: Algorithm selection & Theme selector */}
            <div className="pt-1 flex flex-col lg:flex-row lg:items-center gap-4 lg:gap-5 border-t border-[var(--border-subtle)]/70">
              <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1 min-w-0 pt-3">
                <label
                  className="inline-flex items-center gap-2.5 text-sm font-medium text-[var(--text-primary)] cursor-pointer select-none whitespace-nowrap shrink-0"
                  title="Uncheck to auto-detect matching algorithms from the expected hash length"
                >
                  <input
                    type="checkbox"
                    checked={selectAlgoEnabled}
                    disabled={isHashing}
                    onChange={(e) => {
                      const nextChecked = e.target.checked;
                      setSelectAlgoEnabled(nextChecked);
                      if (!isHashing) {
                        resetResultDisplay();
                      }
                    }}
                    className="h-4 w-4 rounded accent-[var(--accent)] cursor-pointer disabled:cursor-not-allowed"
                  />
                  <span>Select Hash Algorithm</span>
                </label>

                <div className="flex items-center gap-2.5 flex-1 min-w-0">
                  <div className="relative flex-1 sm:max-w-[235px]">
                    <select
                      aria-label="Hash algorithm"
                      value={selectedAlgorithm}
                      disabled={isHashing || !selectAlgoEnabled}
                      onChange={(e) => {
                        const nextAlgo = e.target.value as AnyHashAlgorithm;
                        if (!isTextOnlyAlgorithm(nextAlgo)) {
                          lastFileModeAlgorithmRef.current = nextAlgo;
                        }
                        setSelectedAlgorithm(nextAlgo);
                        if (!isHashing) {
                          resetResultDisplay();
                        }
                      }}
                      className="h-10 w-full appearance-none rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-inset)] pl-3 pr-9 font-mono text-sm text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer transition-colors"
                    >
                      <optgroup label="Hash & Checksum Algorithms">
                        {SUPPORTED_ALGORITHMS.map((algo) => (
                          <option key={algo} value={algo}>
                            {algo}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="HMAC-SHA (Keyed Hashing)">
                        {HMAC_ALGORITHMS.map((algo) => (
                          <option key={algo} value={algo}>
                            {algo}
                          </option>
                        ))}
                      </optgroup>
                      {inputMode === 'text' && (
                        <optgroup label="Password Hashing (Text Mode Only)">
                          {TEXT_ONLY_ALGORITHMS.map((algo) => (
                            <option key={algo} value={algo}>
                              {algo}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                    <ChevronDown
                      className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-muted)]"
                      aria-hidden="true"
                    />
                  </div>

                  <span className="text-xs font-mono text-[var(--text-muted)] whitespace-nowrap shrink-0 tabular-nums">
                    {!selectAlgoEnabled
                      ? 'Auto-detect'
                      : isKdfActive
                        ? 'Password KDF'
                        : isHmacSelected
                          ? `Keyed · ${getExpectedHexLength(selectedAlgorithm) * 4}-bit`
                          : `${getExpectedHexLength(selectedAlgorithm) * 4}-bit`}
                  </span>
                </div>
              </div>

              <div
                aria-hidden="true"
                className="hidden lg:block h-6 w-px bg-[var(--border-subtle)] mt-3 shrink-0"
              />

              <div className="flex items-center gap-3 lg:pt-3 shrink-0">
                <label
                  htmlFor="workspace-theme-select"
                  className="text-sm font-medium text-[var(--text-secondary)] whitespace-nowrap shrink-0"
                >
                  Theme
                </label>
                <div className="relative w-full sm:w-44">
                  <select
                    id="workspace-theme-select"
                    value={preferences.theme}
                    onChange={(e) => updateTheme(e.target.value as AppTheme)}
                    className="h-10 w-full appearance-none rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-inset)] pl-3 pr-9 text-sm text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer transition-colors"
                  >
                    {THEME_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-muted)]"
                    aria-hidden="true"
                  />
                </div>
              </div>
            </div>

            {/* Row 3b: Dynamic HMAC Secret Key (shown ONLY when an HMAC-SHA algorithm is selected) */}
            {isHmacSelected && (
              <div className="pt-4 border-t border-[var(--border-subtle)]/70 space-y-1.5">
                <div className="grid grid-cols-1 sm:grid-cols-[132px_1fr_auto] items-center gap-2.5 sm:gap-3">
                  <label
                    htmlFor="hmac-secret-input"
                    className="text-sm font-medium text-[var(--text-secondary)]"
                  >
                    Secret Key
                  </label>

                  <div className="relative min-w-0">
                    <input
                      id="hmac-secret-input"
                      type={showSecretKey ? 'text' : 'password'}
                      spellCheck={false}
                      autoComplete="off"
                      disabled={isHashing}
                      value={secretKey}
                      onChange={(e) => {
                        setSecretKey(e.target.value);
                        resetStaleResult();
                      }}
                      placeholder={`Enter secret key for ${selectedAlgorithm} (UTF-8)...`}
                      className="h-11 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-inset)] pl-3.5 pr-9 font-mono text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/30 disabled:opacity-55 transition-colors"
                    />
                    {secretKey && !isHashing && (
                      <button
                        type="button"
                        aria-label="Clear secret key"
                        onClick={() => {
                          setSecretKey('');
                          resetStaleResult();
                        }}
                        className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={isHashing}
                    onClick={() => setShowSecretKey((prev) => !prev)}
                    aria-pressed={!showSecretKey}
                    title={showSecretKey ? 'Mask secret key input' : 'Show secret key input'}
                    className="inline-flex h-11 sm:w-40 items-center justify-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-4 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50 disabled:pointer-events-none transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  >
                    {showSecretKey ? (
                      <>
                        <EyeOff
                          className="h-4 w-4 text-[var(--text-secondary)]"
                          aria-hidden="true"
                        />
                        Hide Key
                      </>
                    ) : (
                      <>
                        <Eye
                          className="h-4 w-4 text-[var(--text-secondary)]"
                          aria-hidden="true"
                        />
                        Show Key
                      </>
                    )}
                  </button>
                </div>

                <div className="sm:pl-[144px] text-xs text-[var(--text-muted)]">
                  {secretKey.length > 0
                    ? `${selectedAlgorithm} · ${formatFileSize(secretKeyBytesLength)} UTF-8 key · Never logged`
                    : `Required for ${selectedAlgorithm} · Encoded as UTF-8 · Never written to logs`}
                </div>
              </div>
            )}

            {/* Row 3c: Dynamic Password KDF Controls (Text Mode Only when Argon2id or bcrypt is selected) */}
            {isKdfActive && isTextOnlyAlgorithm(selectedAlgorithm) && (
              <KdfOptionsPanel
                algorithm={selectedAlgorithm}
                salt={selectedAlgorithm === 'ARGON2ID' ? argon2Salt : bcryptSalt}
                presetId={selectedAlgorithm === 'ARGON2ID' ? argon2PresetId : bcryptPresetId}
                disabled={isHashing}
                isVerifyingExpected={cleanPhcInput(expectedHashInput).length > 0}
                bcryptTruncates={bcryptTruncates}
                onSaltChange={(next) => {
                  if (selectedAlgorithm === 'ARGON2ID') {
                    setArgon2Salt(next);
                  } else {
                    setBcryptSalt(next);
                  }
                  resetStaleResult();
                }}
                onGenerateRandomSalt={() => {
                  if (selectedAlgorithm === 'ARGON2ID') {
                    setArgon2Salt(generateRandomArgon2Salt());
                  } else {
                    setBcryptSalt(generateRandomBcryptSalt());
                  }
                  resetStaleResult();
                }}
                onPresetChange={(nextPresetId) => {
                  if (selectedAlgorithm === 'ARGON2ID') {
                    setArgon2PresetId(nextPresetId);
                  } else {
                    setBcryptPresetId(nextPresetId);
                  }
                  resetStaleResult();
                }}
              />
            )}

            {/* Row 4: Action buttons */}
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_auto] gap-2.5 sm:gap-3 pt-1">
              <button
                type="button"
                disabled={isHashing}
                onClick={handleCalculateAndVerify}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-6 text-sm font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-55 disabled:pointer-events-none transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)]"
              >
                <Hash className="h-4 w-4" aria-hidden="true" />
                Calculate &amp; Verify Hash
              </button>

              <button
                type="button"
                disabled={!isHashing}
                onClick={handleCancel}
                className="inline-flex h-11 sm:w-32 items-center justify-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-4 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-45 disabled:pointer-events-none transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={handleClearAll}
                className="inline-flex h-11 sm:w-32 items-center justify-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-4 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                <RotateCcw className="h-3.5 w-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
                Clear All
              </button>
            </div>

            {/* Row 5: Progress & Status Bar */}
            <div className="space-y-1.5">
              <div
                role="progressbar"
                aria-label="Hash calculation progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progressPercent}
                aria-valuetext={progressLabel}
                className="relative h-9 w-full overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-inset)]"
              >
                {/* Progress fill (subtle translucent tint on terminal states so centered text stays WCAG AA legible) */}
                <div
                  className={`h-full transition-[width] duration-150 ease-out ${
                    progressTone === 'working'
                      ? progressBarFillClass
                      : progressTone === 'match'
                        ? 'bg-[var(--success-soft)]'
                        : progressTone === 'mismatch'
                          ? 'bg-[var(--warning-soft)]'
                          : progressTone === 'error'
                            ? 'bg-[var(--danger-soft)]'
                            : progressTone === 'done'
                              ? 'bg-[var(--accent-soft)]'
                              : 'bg-transparent'
                  }`}
                  style={{ width: `${progressPercent}%` }}
                />

                {/* Centered status label + explicit semantic icon (never hue-only) */}
                <div
                  className={`absolute inset-0 flex items-center justify-center gap-2 px-3 font-mono text-xs font-medium tabular-nums select-none ${progressTextClass}`}
                >
                  {progressTone === 'match' && (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  )}
                  {progressTone === 'mismatch' && (
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  )}
                  {progressTone === 'error' && (
                    <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  )}
                  {progressTone === 'done' && (
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                  )}
                  <span className="truncate">{progressLabel}</span>
                </div>
              </div>
            </div>

            {/* Row 6: Calculated Hash output */}
            <div className="space-y-1.5 pt-1">
              <div className="grid grid-cols-1 sm:grid-cols-[132px_1fr_auto] items-start gap-2.5 sm:gap-3">
                <label
                  htmlFor="calculated-hash-output"
                  className="text-sm font-medium text-[var(--text-secondary)] sm:pt-3"
                >
                  Calculated Hash
                </label>

                <textarea
                  id="calculated-hash-output"
                  readOnly
                  spellCheck={false}
                  rows={displayedCalculatedHash.length > 64 ? 2 : 1}
                  value={displayedCalculatedHash}
                  title={displayedCalculatedHash || undefined}
                  placeholder="Calculated hash will appear here..."
                  onFocus={(e) => {
                    if (displayedCalculatedHash) e.currentTarget.select();
                  }}
                  className={`w-full resize-none rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3.5 font-mono text-[13px] leading-[1.45] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/40 min-w-0 break-all ${
                    displayedCalculatedHash.length > 64
                      ? 'py-2.5 min-h-[60px]'
                      : 'h-11 py-[11px] overflow-hidden'
                  }`}
                />

                <div className="flex items-center gap-2 sm:w-40 shrink-0">
                  <button
                    type="button"
                    disabled={!displayedCalculatedHash || isHashing}
                    onClick={() => void handleCopyCalculatedHash()}
                    title="Copy calculated hash to clipboard"
                    className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3.5 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-45 disabled:pointer-events-none transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  >
                    {copiedBriefly ? (
                      <>
                        <Check className="h-4 w-4 text-[var(--success)]" aria-hidden="true" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4 text-[var(--text-secondary)]" aria-hidden="true" />
                        Copy
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={!displayedCalculatedHash || isHashing}
                    onClick={() => void handleSaveHashToFile()}
                    title={`Save calculated hash to file (${shortcutLabel}+S)`}
                    aria-label="Save hash to file"
                    className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-45 disabled:pointer-events-none transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  >
                    {savedFeedback ? (
                      <Check className="h-4 w-4 text-[var(--success)]" aria-hidden="true" />
                    ) : (
                      <Download
                        className="h-4 w-4 text-[var(--text-secondary)]"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                </div>
              </div>

              {savedFeedback && (
                <div role="status" className="sm:pl-[144px] text-xs text-[var(--text-muted)]">
                  {savedFeedback}
                </div>
              )}
            </div>
          </section>

          {/* Quiet unboxed privacy & utility footer note */}
          <footer className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-[var(--text-muted)]">
            <div className="flex flex-wrap items-center gap-2">
              <span>100% client-side</span>
              <span aria-hidden="true">·</span>
              <span>
                {inputMode === 'text'
                  ? 'Text never leaves your browser'
                  : 'Files never leave your browser'}
              </span>
              <span aria-hidden="true">·</span>
              <span>Preferences &amp; logs stored locally</span>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setHelpOpen(true)}
                className="hover:text-[var(--text-primary)] transition-colors whitespace-nowrap"
              >
                How to Use
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => setAboutOpen(true)}
                className="hover:text-[var(--text-primary)] transition-colors whitespace-nowrap"
              >
                About Hexy
              </button>
            </div>
          </footer>
        </div>
      </main>

      {/* Modals */}
      <PreferencesModal
        open={prefsOpen}
        preferences={preferences}
        onClose={() => setPrefsOpen(false)}
        onSave={handleSavePreferences}
      />

      <LogsModal
        open={logsOpen}
        logger={loggerRef.current}
        onClose={() => setLogsOpen(false)}
        onRequestClearConfirm={(onConfirmed) =>
          setNotice({
            variant: 'confirm',
            title: 'Confirm Clear Logs',
            message: 'Clear all persistent log entries stored in this browser?',
            confirmLabel: 'Clear Logs',
            onConfirm: onConfirmed,
          })
        }
        onNotify={(title, message) =>
          setNotice({
            variant: 'info',
            title,
            message,
          })
        }
      />

      <HelpModal
        open={helpOpen}
        shortcutLabel={shortcutLabel}
        onClose={() => setHelpOpen(false)}
      />

      <AboutModal open={aboutOpen} onClose={() => setAboutOpen(false)} />

      <NoticeModal notice={notice} onClose={() => setNotice(null)} />
    </div>
  );
}

export default App;
