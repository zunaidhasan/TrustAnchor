import React, { useMemo, useState } from 'react';
import { Copy, Check, RefreshCw, ShieldCheck, AlertTriangle, Eye, EyeOff } from 'lucide-react';
import {
  auditPassword,
  generatePassphrase,
  generateRandomPassword,
  sha256Hex,
} from '../utils/securityTools';

export default function PasswordLabView() {
  const [tab, setTab] = useState<'generator' | 'auditor' | 'compare'>('generator');

  // Generator state
  const [genMode, setGenMode] = useState<'random' | 'passphrase'>('random');
  const [length, setLength] = useState(20);
  const [upper, setUpper] = useState(true);
  const [lower, setLower] = useState(true);
  const [digits, setDigits] = useState(true);
  const [symbols, setSymbols] = useState(true);
  const [excludeAmbiguous, setExcludeAmbiguous] = useState(true);
  const [wordCount, setWordCount] = useState(4);
  const [separator, setSeparator] = useState('-');
  const [includeNumber, setIncludeNumber] = useState(true);

  const [generated, setGenerated] = useState(() =>
    generateRandomPassword({
      length: 20,
      upper: true,
      lower: true,
      digits: true,
      symbols: true,
      excludeAmbiguous: true,
    })
  );
  const [copied, setCopied] = useState(false);

  // Auditor state
  const [auditInput, setAuditInput] = useState('');
  const [showAuditText, setShowAuditText] = useState(false);

  // Address / Hash comparator state
  const [compareA, setCompareA] = useState('');
  const [compareB, setCompareB] = useState('');
  const [hashInput, setHashInput] = useState('');
  const [hashOutput, setHashOutput] = useState('');
  const [copiedHash, setCopiedHash] = useState(false);

  const regenerate = (nextMode = genMode) => {
    if (nextMode === 'random') {
      setGenerated(
        generateRandomPassword({ length, upper, lower, digits, symbols, excludeAmbiguous })
      );
    } else {
      setGenerated(generatePassphrase(wordCount, separator, includeNumber));
    }
    setCopied(false);
  };

  const genAudit = useMemo(() => auditPassword(generated), [generated]);
  const userAudit = useMemo(() => auditPassword(auditInput), [auditInput]);

  const handleCopy = async (val: string, setter: (v: boolean) => void) => {
    try {
      await navigator.clipboard.writeText(val);
      setter(true);
      setTimeout(() => setter(false), 1600);
    } catch {
      // Ignore
    }
  };

  const handleComputeHash = async () => {
    if (!hashInput) {
      setHashOutput('');
      return;
    }
    const digest = await sha256Hex(hashInput);
    setHashOutput(digest);
    setCopiedHash(false);
  };

  const trimmedA = compareA.trim();
  const trimmedB = compareB.trim();
  const hasBoth = trimmedA.length > 0 && trimmedB.length > 0;
  const exactMatch = hasBoth && trimmedA === trimmedB;
  const caseOnlyDiff = hasBoth && !exactMatch && trimmedA.toLowerCase() === trimmedB.toLowerCase();

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Password Lab
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Generated with <code className="font-mono text-xs">crypto.getRandomValues()</code> strictly in your browser — never leaves your device and works offline.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg self-start sm:self-auto">
          {([
            { id: 'generator', label: 'Generator' },
            { id: 'auditor', label: 'Strength check' },
            { id: 'compare', label: 'Verify & hash' },
          ] as const).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                tab === item.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'generator' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6 max-w-3xl">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start">
              {(['random', 'passphrase'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setGenMode(m);
                    regenerate(m);
                  }}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    genMode === m
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {m === 'random' ? 'Random password' : 'Passphrase'}
                </button>
              ))}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {genAudit.label} · {genAudit.entropyBits} bits · {genAudit.crackTimeLabel}
            </p>
          </div>

          <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
            <code className="text-base sm:text-lg font-mono text-slate-900 dark:text-slate-100 break-all select-all">
              {generated}
            </code>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => regenerate()}
                className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
                aria-label="Generate another"
              >
                <RefreshCw className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => handleCopy(generated, setCopied)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-teal-700 hover:bg-teal-800 dark:bg-teal-500 dark:hover:bg-teal-400 text-white dark:text-slate-950 whitespace-nowrap"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>

          {genMode === 'random' ? (
            <div className="space-y-5">
              <div>
                <div className="flex justify-between text-xs mb-2">
                  <label htmlFor="pw-len" className="font-medium text-slate-700 dark:text-slate-300">
                    Length
                  </label>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100 font-semibold">
                    {length} characters
                  </span>
                </div>
                <input
                  id="pw-len"
                  type="range"
                  min={8}
                  max={48}
                  value={length}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setLength(next);
                    setGenerated(
                      generateRandomPassword({
                        length: next,
                        upper,
                        lower,
                        digits,
                        symbols,
                        excludeAmbiguous,
                      })
                    );
                  }}
                  className="w-full accent-teal-700 dark:accent-teal-400"
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-sm">
                {[
                  { label: 'Uppercase (A–Z)', value: upper, set: setUpper },
                  { label: 'Lowercase (a–z)', value: lower, set: setLower },
                  { label: 'Numbers (0–9)', value: digits, set: setDigits },
                  { label: 'Symbols (!@#$)', value: symbols, set: setSymbols },
                  { label: 'Avoid lookalikes', value: excludeAmbiguous, set: setExcludeAmbiguous },
                ].map((opt) => (
                  <label
                    key={opt.label}
                    className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none"
                  >
                    <input
                      type="checkbox"
                      checked={opt.value}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        opt.set(checked);
                      }}
                      className="rounded border-slate-300 dark:border-slate-700 accent-teal-700 dark:accent-teal-400"
                    />
                    <span>{opt.label}</span>
                  </label>
                ))}
              </div>
              <button
                type="button"
                onClick={() => regenerate('random')}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Apply &amp; regenerate</span>
              </button>
            </div>
          ) : (
            <div className="space-y-5">
              <div>
                <div className="flex justify-between text-xs mb-2">
                  <label htmlFor="pp-words" className="font-medium text-slate-700 dark:text-slate-300">
                    Word count
                  </label>
                  <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                    {wordCount} words
                  </span>
                </div>
                <input
                  id="pp-words"
                  type="range"
                  min={3}
                  max={7}
                  value={wordCount}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setWordCount(next);
                    setGenerated(generatePassphrase(next, separator, includeNumber));
                  }}
                  className="w-full accent-teal-700 dark:accent-teal-400"
                />
              </div>

              <div className="flex flex-wrap items-center gap-6">
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-slate-600 dark:text-slate-400">Separator:</span>
                  {['-', '.', '_', ' '].map((sep) => (
                    <button
                      key={sep}
                      type="button"
                      onClick={() => {
                        setSeparator(sep);
                        setGenerated(generatePassphrase(wordCount, sep, includeNumber));
                      }}
                      className={`px-2.5 py-1 rounded border text-xs font-mono ${
                        separator === sep
                          ? 'bg-teal-50 dark:bg-teal-950/60 border-teal-600 dark:border-teal-400 text-teal-800 dark:text-teal-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {sep === ' ' ? 'Space' : sep}
                    </button>
                  ))}
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeNumber}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setIncludeNumber(next);
                      setGenerated(generatePassphrase(wordCount, separator, next));
                    }}
                    className="accent-teal-700 dark:accent-teal-400"
                  />
                  <span>Add two-digit number</span>
                </label>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'auditor' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6 max-w-3xl">
          <div className="space-y-1.5">
            <label htmlFor="audit-input" className="block text-sm font-medium text-slate-900 dark:text-slate-100">
              Test a password locally
            </label>
            <div className="relative">
              <input
                id="audit-input"
                type={showAuditText ? 'text' : 'password'}
                value={auditInput}
                onChange={(e) => setAuditInput(e.target.value)}
                placeholder="Type a password to estimate offline crack resistance"
                className="w-full pl-3.5 pr-10 py-2.5 rounded-lg text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
              />
              <button
                type="button"
                onClick={() => setShowAuditText((p) => !p)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                aria-label={showAuditText ? 'Hide text' : 'Show text'}
              >
                {showAuditText ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
              <span className="font-semibold text-slate-900 dark:text-slate-100">{userAudit.label}</span>
              <span className="font-mono tabular-nums">
                {userAudit.entropyBits} bits · Estimated crack time: {userAudit.crackTimeLabel}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1.5 h-2">
              {[0, 1, 2, 3].map((step) => {
                const filled = auditInput.length > 0 && (userAudit.score > step || step === 0);
                const color =
                  userAudit.score <= 1
                    ? 'bg-red-500'
                    : userAudit.score === 2
                    ? 'bg-amber-500'
                    : 'bg-emerald-600 dark:bg-emerald-500';
                return (
                  <div
                    key={step}
                    className={`rounded-full transition-colors ${filled ? color : 'bg-slate-200 dark:bg-slate-800'}`}
                  />
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs pt-2 border-t border-slate-200 dark:border-slate-800">
            {[
              { ok: userAudit.checks.length, label: '12+ characters' },
              { ok: userAudit.checks.upper, label: 'Uppercase letters' },
              { ok: userAudit.checks.lower, label: 'Lowercase letters' },
              { ok: userAudit.checks.digit, label: 'Numbers' },
              { ok: userAudit.checks.symbol, label: 'Symbols' },
              { ok: userAudit.checks.noCommonPattern, label: 'No common patterns' },
            ].map((item) => (
              <div key={item.label} className="flex items-center gap-2">
                <ShieldCheck
                  className={`h-4 w-4 shrink-0 ${
                    item.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-300 dark:text-slate-700'
                  }`}
                />
                <span className={item.ok ? 'text-slate-900 dark:text-slate-100' : 'text-slate-500 dark:text-slate-400'}>
                  {item.label}
                </span>
              </div>
            ))}
          </div>

          <div className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400">
            <p className="font-medium text-slate-900 dark:text-slate-100">Recommendations</p>
            <ul className="list-disc pl-4 space-y-1">
              {userAudit.suggestions.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {tab === 'compare' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Address &amp; hash comparator
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Prevent clipboard-swap mistakes by verifying two wallet addresses or download checksums match character-for-character.
              </p>
            </div>
            <div>
              <label htmlFor="cmp-a" className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                Expected value
              </label>
              <textarea
                id="cmp-a"
                rows={2}
                value={compareA}
                onChange={(e) => setCompareA(e.target.value)}
                placeholder="Paste original address or checksum..."
                className="w-full px-3 py-2 rounded-lg text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="cmp-b" className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                Pasted value
              </label>
              <textarea
                id="cmp-b"
                rows={2}
                value={compareB}
                onChange={(e) => setCompareB(e.target.value)}
                placeholder="Paste destination address or checksum..."
                className="w-full px-3 py-2 rounded-lg text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              />
            </div>

            {hasBoth && (
              <div
                className={`p-3.5 rounded-lg border text-xs flex items-start gap-2.5 ${
                  exactMatch
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900/60 text-emerald-800 dark:text-emerald-300'
                    : caseOnlyDiff
                    ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900/60 text-amber-800 dark:text-amber-300'
                    : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900/60 text-red-800 dark:text-red-300'
                }`}
              >
                {exactMatch ? (
                  <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                )}
                <div>
                  <p className="font-semibold">
                    {exactMatch
                      ? 'Exact match confirmed'
                      : caseOnlyDiff
                      ? 'Same letters, different capitalization'
                      : 'Mismatch detected — do not proceed'}
                  </p>
                  {!exactMatch && (
                    <p className="mt-0.5">
                      Length {trimmedA.length} vs {trimmedB.length} characters. Check every character before sending funds or trusting a file.
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                SHA-256 fingerprint generator
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Compute a deterministic cryptographic hash of any text using your browser&apos;s built-in Web Crypto API.
              </p>
            </div>
            <textarea
              rows={3}
              value={hashInput}
              onChange={(e) => setHashInput(e.target.value)}
              placeholder="Enter text, config snippet, or message..."
              className="w-full px-3 py-2 rounded-lg text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            />
            <button
              type="button"
              onClick={handleComputeHash}
              className="px-4 py-2 rounded-lg text-xs font-semibold bg-teal-700 hover:bg-teal-800 dark:bg-teal-500 dark:hover:bg-teal-400 text-white dark:text-slate-950 whitespace-nowrap"
            >
              Compute SHA-256
            </button>
            {hashOutput && (
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span>SHA-256 digest</span>
                  <button
                    type="button"
                    onClick={() => handleCopy(hashOutput, setCopiedHash)}
                    className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 font-medium"
                  >
                    {copiedHash ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedHash ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <p className="text-xs font-mono text-slate-900 dark:text-slate-100 break-all select-all">
                  {hashOutput}
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
