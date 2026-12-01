import { useState } from 'react';
import {
  ALGORITHM_INFO_LIST,
  HMAC_ALGORITHM_INFO_LIST,
  TEXT_ONLY_ALGORITHM_INFO_LIST,
} from '../utils/hashUtils';
import { Modal } from './Modal';

interface HelpModalProps {
  open: boolean;
  shortcutLabel: string;
  onClose: () => void;
}

export function HelpModal({ open, shortcutLabel, onClose }: HelpModalProps) {
  const [activeTab, setActiveTab] = useState<'guide' | 'algorithms'>('guide');
  const totalAlgorithms =
    ALGORITHM_INFO_LIST.length +
    HMAC_ALGORITHM_INFO_LIST.length +
    TEXT_ONLY_ALGORITHM_INFO_LIST.length;

  return (
    <Modal
      open={open}
      title="How to Use Hexy"
      onClose={onClose}
      maxWidthClass="max-w-2xl"
      footer={
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 text-sm font-medium rounded-lg bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          Close
        </button>
      }
    >
      <div className="space-y-5">
        <div
          role="tablist"
          aria-label="Help sections"
          className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-inset)] p-1 border border-[var(--border-subtle)]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'guide'}
            onClick={() => setActiveTab('guide')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'guide'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            Usage &amp; Shortcuts
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'algorithms'}
            onClick={() => setActiveTab('algorithms')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'algorithms'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            Supported Algorithms ({totalAlgorithms})
          </button>
        </div>

        {activeTab === 'guide' ? (
          <div className="space-y-5 text-sm leading-relaxed text-[var(--text-secondary)]">
            <div className="space-y-3.5">
              <div>
                <h3 className="font-semibold text-[var(--text-primary)]">
                  1. Select a File or Switch to Text Mode
                </h3>
                <p className="mt-0.5">
                  Click <strong className="text-[var(--text-primary)]">Browse</strong> (or{' '}
                  <strong className="text-[var(--text-primary)]">File → Open...</strong>), or drag
                  and drop a file directly onto the window. To hash bare UTF-8 text instead of a
                  file, toggle <strong className="text-[var(--text-primary)]">Edit → Text Mode</strong>{' '}
                  and type, paste, or load a plain-text file. All hashing happens strictly inside
                  your browser — data never leaves your device.
                </p>
              </div>

              <div>
                <h3 className="font-semibold text-[var(--text-primary)]">
                  2. Calculate &amp; Verify Standard or HMAC-SHA Hashes
                </h3>
                <p className="mt-0.5">
                  Pick any standard hash or an{' '}
                  <strong className="text-[var(--text-primary)]">HMAC-SHA</strong> algorithm (such
                  as <strong className="text-[var(--text-primary)]">HMAC-SHA-256</strong> or{' '}
                  <strong className="text-[var(--text-primary)]">HMAC-SHA-512</strong>) and click{' '}
                  <strong className="text-[var(--text-primary)]">Calculate &amp; Verify Hash</strong>{' '}
                  (or press <strong className="text-[var(--text-primary)]">Enter</strong>). The{' '}
                  <strong className="text-[var(--text-primary)]">Secret Key</strong> field appears
                  automatically only when an HMAC-SHA algorithm is selected, and keys are never
                  written to activity logs. Expected Hash accepts lowercase/uppercase hex,
                  space-separated hex,{' '}
                  <code className="px-1 py-0.5 rounded bg-[var(--bg-inset)] text-xs text-[var(--text-primary)]">
                    0x
                  </code>{' '}
                  prefix, colon-separated byte hex, and standard or URL-safe Base64 digests.
                </p>
              </div>

              <div>
                <h3 className="font-semibold text-[var(--text-primary)]">
                  3. Argon2id &amp; bcrypt (Text Mode Only)
                </h3>
                <p className="mt-0.5">
                  In <strong className="text-[var(--text-primary)]">Edit → Text Mode</strong>, you
                  can select <strong className="text-[var(--text-primary)]">ARGON2ID</strong> or{' '}
                  <strong className="text-[var(--text-primary)]">BCRYPT</strong> with a custom or
                  randomly generated salt and OWASP cost/memory presets. Paste a standard{' '}
                  <code className="px-1 py-0.5 rounded bg-[var(--bg-inset)] text-xs text-[var(--text-primary)]">
                    $argon2id$...
                  </code>{' '}
                  or{' '}
                  <code className="px-1 py-0.5 rounded bg-[var(--bg-inset)] text-xs text-[var(--text-primary)]">
                    $2a$ / $2b$ / $2y$
                  </code>{' '}
                  string into <strong className="text-[var(--text-primary)]">Expected Hash</strong>{' '}
                  to verify against its embedded salt and parameters.
                </p>
              </div>

              <div>
                <h3 className="font-semibold text-[var(--text-primary)]">
                  4. Auto-Detect Algorithm
                </h3>
                <p className="mt-0.5">
                  Uncheck <strong className="text-[var(--text-primary)]">Select Hash Algorithm</strong>{' '}
                  and provide an expected hex or Base64 hash to automatically test all standard
                  unkeyed algorithms matching its digest length. Keyed HMAC-SHA algorithms and
                  password KDFs (Argon2id, bcrypt) are excluded from length-based Auto-Detect.
                </p>
              </div>

              <div>
                <h3 className="font-semibold text-[var(--text-primary)]">
                  5. Preferences &amp; Persistent Logs
                </h3>
                <p className="mt-0.5">
                  Use <strong className="text-[var(--text-primary)]">Edit → Preferences...</strong>{' '}
                  to configure your default theme, default algorithm, hash case, and popup options.
                  Use <strong className="text-[var(--text-primary)]">Edit → Logs...</strong> to
                  inspect, copy, export, or clear local browser activity logs.
                </p>
              </div>
            </div>

            <div className="pt-4 border-t border-[var(--border-subtle)]">
              <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-2.5">
                Keyboard Shortcuts
              </h3>
              <div className="overflow-hidden rounded-lg border border-[var(--border-subtle)]">
                <table className="w-full text-left text-xs">
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {[
                      [`${shortcutLabel}+O`, 'Open file / Load text file'],
                      [`${shortcutLabel}+S`, 'Save calculated hash to file'],
                      [`${shortcutLabel}+,`, 'Open Preferences'],
                      [`${shortcutLabel}+L`, 'View persistent logs'],
                      ['Enter', 'Calculate & Verify Hash (outside text area)'],
                      [`${shortcutLabel}+Enter`, 'Calculate & Verify Hash (including Text Mode)'],
                      ['F1', 'Show How to Use'],
                    ].map(([keys, desc]) => (
                      <tr key={keys} className="bg-[var(--bg-inset)]/50">
                        <td className="px-3.5 py-2 font-mono font-medium text-[var(--text-primary)] w-32">
                          {keys}
                        </td>
                        <td className="px-3.5 py-2 text-[var(--text-secondary)]">{desc}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Hash &amp; Checksum Algorithms ({ALGORITHM_INFO_LIST.length})
              </h3>
              <div className="overflow-hidden rounded-lg border border-[var(--border-subtle)]">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)]">
                      <th className="px-3.5 py-2.5 font-semibold">Algorithm</th>
                      <th className="px-3.5 py-2.5 font-semibold">Family</th>
                      <th className="px-3.5 py-2.5 font-semibold text-right">Digest Size</th>
                      <th className="px-3.5 py-2.5 font-semibold text-right">Hex Length</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {ALGORITHM_INFO_LIST.map((info) => (
                      <tr
                        key={info.name}
                        className="hover:bg-[var(--bg-hover)]/60 transition-colors"
                      >
                        <td className="px-3.5 py-2 font-mono font-medium text-[var(--text-primary)]">
                          {info.name}
                        </td>
                        <td className="px-3.5 py-2 text-[var(--text-secondary)]">{info.family}</td>
                        <td className="px-3.5 py-2 font-mono text-right text-[var(--text-secondary)] tabular-nums">
                          {info.bits}-bit
                        </td>
                        <td className="px-3.5 py-2 font-mono text-right text-[var(--text-secondary)] tabular-nums">
                          {info.hexLength} chars
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                HMAC-SHA Keyed Hashing ({HMAC_ALGORITHM_INFO_LIST.length} · File &amp; Text Mode)
              </h3>
              <div className="overflow-hidden rounded-lg border border-[var(--border-subtle)]">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)]">
                      <th className="px-3.5 py-2.5 font-semibold">Algorithm</th>
                      <th className="px-3.5 py-2.5 font-semibold">Family</th>
                      <th className="px-3.5 py-2.5 font-semibold text-right">Digest Size</th>
                      <th className="px-3.5 py-2.5 font-semibold text-right">Hex Length</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {HMAC_ALGORITHM_INFO_LIST.map((info) => (
                      <tr
                        key={info.name}
                        className="hover:bg-[var(--bg-hover)]/60 transition-colors"
                      >
                        <td className="px-3.5 py-2 font-mono font-medium text-[var(--text-primary)]">
                          {info.name}
                        </td>
                        <td className="px-3.5 py-2 text-[var(--text-secondary)]">{info.family}</td>
                        <td className="px-3.5 py-2 font-mono text-right text-[var(--text-secondary)] tabular-nums">
                          {info.bits}-bit
                        </td>
                        <td className="px-3.5 py-2 font-mono text-right text-[var(--text-secondary)] tabular-nums">
                          {info.hexLength} chars
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Password Hashing (Text Mode Only · {TEXT_ONLY_ALGORITHM_INFO_LIST.length})
              </h3>
              <div className="overflow-hidden rounded-lg border border-[var(--border-subtle)]">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-inset)] text-[var(--text-secondary)]">
                      <th className="px-3.5 py-2.5 font-semibold">Algorithm</th>
                      <th className="px-3.5 py-2.5 font-semibold">Family</th>
                      <th className="px-3.5 py-2.5 font-semibold">Format</th>
                      <th className="px-3.5 py-2.5 font-semibold">Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {TEXT_ONLY_ALGORITHM_INFO_LIST.map((info) => (
                      <tr
                        key={info.name}
                        className="hover:bg-[var(--bg-hover)]/60 transition-colors"
                      >
                        <td className="px-3.5 py-2 font-mono font-medium text-[var(--text-primary)]">
                          {info.name}
                        </td>
                        <td className="px-3.5 py-2 text-[var(--text-secondary)]">{info.family}</td>
                        <td className="px-3.5 py-2 font-mono text-[var(--text-secondary)]">
                          {info.format}
                        </td>
                        <td className="px-3.5 py-2 text-[var(--text-secondary)]">{info.notes}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
