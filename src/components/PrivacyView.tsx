import React from 'react';
import { ShieldCheck, Lock, Database, FileText } from 'lucide-react';

export default function PrivacyView() {
  return (
    <div className="space-y-8 max-w-4xl">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          Trust, Privacy &amp; Terms
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          Plain-language documentation covering what stays on your device, what touches our server, retention limits, and our commitments.
        </p>
      </div>

      {/* What leaves your browser matrix */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800">
        <div className="p-5 flex items-center gap-2.5">
          <Lock className="h-4 w-4 text-teal-700 dark:text-teal-400 shrink-0" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            What leaves your browser
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <th className="py-3 px-5 font-medium">Tool</th>
                <th className="py-3 px-4 font-medium">Runs where</th>
                <th className="py-3 px-5 font-medium">Server logging / retention</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
              <tr>
                <td className="py-3.5 px-5 font-medium text-slate-900 dark:text-slate-100">Password Lab &amp; Auditor</td>
                <td className="py-3.5 px-4 text-emerald-700 dark:text-emerald-400 font-medium">100% in browser</td>
                <td className="py-3.5 px-5 text-slate-600 dark:text-slate-400">Never sent over the network or saved anywhere.</td>
              </tr>
              <tr>
                <td className="py-3.5 px-5 font-medium text-slate-900 dark:text-slate-100">Address Comparator &amp; SHA-256</td>
                <td className="py-3.5 px-4 text-emerald-700 dark:text-emerald-400 font-medium">100% in browser</td>
                <td className="py-3.5 px-5 text-slate-600 dark:text-slate-400">Uses Web Crypto locally; zero network requests.</td>
              </tr>
              <tr>
                <td className="py-3.5 px-5 font-medium text-slate-900 dark:text-slate-100">URL Tracking Cleaner &amp; JWT Inspector</td>
                <td className="py-3.5 px-4 text-emerald-700 dark:text-emerald-400 font-medium">100% in browser</td>
                <td className="py-3.5 px-5 text-slate-600 dark:text-slate-400">Available offline. Tokens are never uploaded.</td>
              </tr>
              <tr>
                <td className="py-3.5 px-5 font-medium text-slate-900 dark:text-slate-100">Link Inspector</td>
                <td className="py-3.5 px-4 text-slate-700 dark:text-slate-300 font-medium">Server proxy + public feeds</td>
                <td className="py-3.5 px-5 text-slate-600 dark:text-slate-400">Logs store only a hashed host identifier and status code — never full submitted URLs.</td>
              </tr>
              <tr>
                <td className="py-3.5 px-5 font-medium text-slate-900 dark:text-slate-100">Chain &amp; Wallet Lookup</td>
                <td className="py-3.5 px-4 text-slate-700 dark:text-slate-300 font-medium">Server RPC gateway</td>
                <td className="py-3.5 px-5 text-slate-600 dark:text-slate-400">Cached in memory for 30–45s to prevent RPC rate limits.</td>
              </tr>
              <tr>
                <td className="py-3.5 px-5 font-medium text-slate-900 dark:text-slate-100">Optional Account Sync</td>
                <td className="py-3.5 px-4 text-slate-700 dark:text-slate-300 font-medium">SQLite database</td>
                <td className="py-3.5 px-5 text-slate-600 dark:text-slate-400">Passwords salted &amp; scrypt-hashed; only saved watchlist/history/checklist are stored.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* What we never do */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            <ShieldCheck className="h-4 w-4 text-teal-700 dark:text-teal-400 shrink-0" />
            <span>What we never do</span>
          </div>
          <ul className="space-y-2 text-sm text-slate-600 dark:text-slate-400 list-disc pl-5 leading-relaxed">
            <li>Never transmit generated or audited passwords to any server.</li>
            <li>Never sell, broker, or share user data with ad networks or data brokers.</li>
            <li>Never execute remote HTML or JavaScript returned by inspected URLs.</li>
            <li>Never log raw Authorization headers, cookies, passwords, or full query strings.</li>
            <li>Never ask for wallet seed phrases, private keys, or transaction signatures.</li>
          </ul>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            <Database className="h-4 w-4 text-teal-700 dark:text-teal-400 shrink-0" />
            <span>Data retention policy</span>
          </div>
          <ul className="space-y-2 text-sm text-slate-600 dark:text-slate-400 list-disc pl-5 leading-relaxed">
            <li><strong>Guest mode:</strong> Everything stays in your browser&apos;s <code className="font-mono text-xs">localStorage</code> until you clear it.</li>
            <li><strong>Shared inspection links:</strong> Expire automatically after 24 hours and strip URL paths/query parameters by default.</li>
            <li><strong>Access tokens:</strong> Short-lived (15 minutes) in memory only.</li>
            <li><strong>Refresh tokens:</strong> Rotated on every use, revoked on replay, and purged after 7 days.</li>
            <li><strong>RPC cache:</strong> Held only in memory for 30–45 seconds.</li>
          </ul>
        </div>
      </section>

      {/* Terms of Service */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
          <FileText className="h-4 w-4 text-teal-700 dark:text-teal-400 shrink-0" />
          <span>Terms of Service (summary)</span>
        </div>
        <div className="space-y-2.5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          <p>
            TrustAnchor is provided as an informational safety and productivity tool. Automated link checks, TLS checks, and third-party threat feeds (such as GoPlus, URLHaus, and RugCheck) reduce risk but cannot guarantee that any website or smart contract is 100% safe.
          </p>
          <p>
            You agree not to use Link Inspector to probe internal networks, bypass access controls, perform denial-of-service scans, or inspect illegal destinations. Always verify financial transactions independently and never rely solely on automated risk indicators.
          </p>
          <p>
            TrustAnchor is open-source software licensed under the MIT License. You may self-host your own instance with your own RPC and threat-intelligence keys for maximum control.
          </p>
        </div>
      </section>
    </div>
  );
}
