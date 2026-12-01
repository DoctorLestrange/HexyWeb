import { ChevronDown, Dices, X } from 'lucide-react';
import type { TextOnlyAlgorithm } from '../utils/hashUtils';
import { ARGON2ID_PRESETS, BCRYPT_PRESETS } from '../utils/kdfEngine';

interface KdfOptionsPanelProps {
  algorithm: TextOnlyAlgorithm;
  salt: string;
  presetId: string;
  disabled: boolean;
  isVerifyingExpected: boolean;
  bcryptTruncates: boolean;
  onSaltChange: (next: string) => void;
  onGenerateRandomSalt: () => void;
  onPresetChange: (nextPresetId: string) => void;
}

export function KdfOptionsPanel({
  algorithm,
  salt,
  presetId,
  disabled,
  isVerifyingExpected,
  bcryptTruncates,
  onSaltChange,
  onGenerateRandomSalt,
  onPresetChange,
}: KdfOptionsPanelProps) {
  const isArgon2 = algorithm === 'ARGON2ID';
  const inputsDisabled = disabled || isVerifyingExpected;

  return (
    <div
      aria-label={`${algorithm} parameters`}
      className="pt-4 space-y-3 border-t border-[var(--border-subtle)]/70"
    >
      {/* Row A: Salt + Generate Random */}
      <div className="grid grid-cols-1 sm:grid-cols-[132px_1fr_auto] items-center gap-2.5 sm:gap-3">
        <label
          htmlFor="kdf-salt-input"
          className="text-sm font-medium text-[var(--text-secondary)]"
        >
          Salt
        </label>

        <div className="relative min-w-0">
          <input
            id="kdf-salt-input"
            type="text"
            spellCheck={false}
            autoComplete="off"
            disabled={inputsDisabled}
            value={salt}
            onChange={(e) => onSaltChange(e.target.value)}
            placeholder={
              isArgon2
                ? 'Auto-generated if blank (min 8 bytes UTF-8)...'
                : 'Auto-generated if blank (22-char bcrypt Base64 or 32-char hex)...'
            }
            className="h-11 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-inset)] pl-3.5 pr-9 font-mono text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/30 disabled:opacity-55 disabled:cursor-not-allowed transition-colors"
          />
          {salt && !inputsDisabled && (
            <button
              type="button"
              aria-label="Clear salt"
              onClick={() => onSaltChange('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <button
          type="button"
          disabled={inputsDisabled}
          onClick={onGenerateRandomSalt}
          title={
            isArgon2
              ? 'Generate a cryptographically random 16-byte salt'
              : 'Generate a cryptographically random 22-character bcrypt salt'
          }
          className="inline-flex h-11 sm:w-40 items-center justify-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-2.5 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50 disabled:pointer-events-none transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          <Dices className="h-4 w-4 text-[var(--text-secondary)] shrink-0" aria-hidden="true" />
          Generate Random
        </button>
      </div>

      {/* Row B: Cost / Memory Preset */}
      <div className="space-y-1.5">
        <div className="grid grid-cols-1 sm:grid-cols-[132px_1fr_auto] items-center gap-2.5 sm:gap-3">
          <label
            htmlFor="kdf-preset-select"
            className="text-sm font-medium text-[var(--text-secondary)]"
          >
            {isArgon2 ? 'Memory / Cost' : 'Work Factor'}
          </label>

          <div className="relative min-w-0">
            <select
              id="kdf-preset-select"
              disabled={inputsDisabled}
              value={presetId}
              onChange={(e) => onPresetChange(e.target.value)}
              className="h-10 w-full appearance-none rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-inset)] pl-3 pr-9 text-sm text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer transition-colors"
            >
              {isArgon2
                ? ARGON2ID_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.label}
                    </option>
                  ))
                : BCRYPT_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.label}
                    </option>
                  ))}
            </select>
            <ChevronDown
              className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-muted)]"
              aria-hidden="true"
            />
          </div>

          <span className="text-xs font-mono text-[var(--text-muted)] sm:w-40 sm:text-right whitespace-nowrap shrink-0">
            {isArgon2 ? 'RFC 9106 · v19' : 'OpenBSD · $2b$'}
          </span>
        </div>

        <div
          className={`sm:pl-[144px] text-xs ${
            !isVerifyingExpected && !isArgon2 && bcryptTruncates
              ? 'text-[var(--warning)]'
              : 'text-[var(--text-muted)]'
          }`}
        >
          {isVerifyingExpected
            ? 'Expected Hash entered — verification automatically uses the salt and cost embedded in that string.'
            : !isArgon2 && bcryptTruncates
              ? 'Note: bcrypt truncates inputs longer than 72 UTF-8 bytes.'
              : isArgon2
                ? 'Outputs standard PHC string ($argon2id$v=19$...). Leave Salt blank to auto-generate a random salt.'
                : 'Outputs 60-character OpenBSD hash ($2b$). Verification accepts $2a$, $2b$, and $2y$ strings.'}
        </div>
      </div>
    </div>
  );
}
