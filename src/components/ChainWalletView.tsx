import React, { useEffect, useState } from 'react';
import {
  RefreshCw,
  BookmarkPlus,
  Trash2,
  Copy,
  Check,
  Download,
  AlertCircle,
  ArrowLeftRight,
} from 'lucide-react';
import { BlockchainInfo, ChainType, WalletLookupResult, WatchlistItem } from '../types';
import { downloadCsv } from '../utils/securityTools';

interface ChainWalletViewProps {
  watchlist: WatchlistItem[];
  pendingItem: WatchlistItem | null;
  onClearPendingItem: () => void;
  onAddWatchItem: (item: WatchlistItem) => void;
  onDeleteWatchItem: (id: string) => void;
}

const QUICK_CONTRACTS: Array<{ label: string; chain: ChainType; address: string }> = [
  { label: 'USDC · Ethereum', chain: 'EVM', address: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48' },
  { label: 'USDT · Ethereum', chain: 'EVM', address: '0xdac17f958d2ee523a2206206994597c13d831ec7' },
  { label: 'WETH · Ethereum', chain: 'EVM', address: '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2' },
  { label: 'USDC · Solana', chain: 'Solana', address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' },
  { label: 'Wrapped SOL · Solana', chain: 'Solana', address: 'So11111111111111111111111111111111111111112' },
];

export default function ChainWalletView({
  watchlist,
  pendingItem,
  onClearPendingItem,
  onAddWatchItem,
  onDeleteWatchItem,
}: ChainWalletViewProps) {
  const [mode, setMode] = useState<'contract' | 'wallet' | 'converter'>('contract');
  const [chain, setChain] = useState<ChainType>('EVM');
  const [address, setAddress] = useState('0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48');
  const [tokenFilterAddr, setTokenFilterAddr] = useState('0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48');
  const [contractInfo, setContractInfo] = useState<BlockchainInfo | null>(null);
  const [walletInfo, setWalletInfo] = useState<WalletLookupResult | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [saveLabel, setSaveLabel] = useState('');
  const [saveNote, setSaveNote] = useState('');
  const [showSaveForm, setShowSaveForm] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [watchSearch, setWatchSearch] = useState('');

  // Unit converter state
  const [ethAmount, setEthAmount] = useState('1');
  const [solAmount, setSolAmount] = useState('1');
  const [rawTokenAmount, setRawTokenAmount] = useState('1000000');
  const [tokenDecimals, setTokenDecimals] = useState('6');

  const fetchContract = async (targetChain: ChainType, targetAddress: string) => {
    setIsLoading(true);
    setError('');
    try {
      const res = await fetch(
        `/api/blockchain/info?chain=${encodeURIComponent(targetChain)}&address=${encodeURIComponent(targetAddress.trim())}`
      );
      const data = await res.json();
      if (res.ok && data.success && data.data) {
        setContractInfo(data.data);
      } else {
        setContractInfo(null);
        setError(data.message || 'Unable to verify this address.');
      }
    } catch {
      setContractInfo(null);
      setError('Could not connect to the blockchain lookup service.');
    } finally {
      setIsLoading(false);
    }
  };

  const fetchWallet = async (targetChain: ChainType, targetAddress: string, optionalToken: string) => {
    setIsLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({
        chain: targetChain,
        address: targetAddress.trim(),
      });
      if (optionalToken.trim()) params.set('token', optionalToken.trim());
      const res = await fetch(`/api/blockchain/wallet?${params.toString()}`);
      const data = await res.json();
      if (res.ok && data.success && data.data) {
        setWalletInfo(data.data);
      } else {
        setWalletInfo(null);
        setError(data.message || 'Unable to check wallet balance.');
      }
    } catch {
      setWalletInfo(null);
      setError('Could not connect to the blockchain lookup service.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (pendingItem) {
      setChain(pendingItem.chain);
      setAddress(pendingItem.address);
      if (pendingItem.kind === 'wallet') {
        setMode('wallet');
        fetchWallet(pendingItem.chain, pendingItem.address, '');
      } else {
        setMode('contract');
        fetchContract(pendingItem.chain, pendingItem.address);
      }
      onClearPendingItem();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingItem]);

  useEffect(() => {
    if (!contractInfo && !pendingItem) {
      fetchContract('EVM', '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleLookupSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!address.trim()) return;
    if (mode === 'contract') {
      fetchContract(chain, address);
    } else if (mode === 'wallet') {
      fetchWallet(chain, address, tokenFilterAddr);
    }
  };

  const handleSaveCurrent = (e: React.FormEvent) => {
    e.preventDefault();
    const targetAddr = mode === 'wallet' ? walletInfo?.address || address : contractInfo?.contractAddress || address;
    if (!targetAddr.trim() || !saveLabel.trim()) return;
    onAddWatchItem({
      id: crypto.randomUUID(),
      label: saveLabel.trim(),
      chain,
      address: targetAddr.trim(),
      kind: mode === 'wallet' ? 'wallet' : 'contract',
      symbol: mode === 'wallet' ? walletInfo?.nativeSymbol : contractInfo?.symbol,
      note: saveNote.trim() || undefined,
      addedAt: new Date().toISOString(),
    });
    setSaveLabel('');
    setSaveNote('');
    setShowSaveForm(false);
  };

  const handleCopy = async (val: string, key: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      // Ignore
    }
  };

  const filteredWatchlist = watchlist.filter((item) => {
    const q = watchSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      item.label.toLowerCase().includes(q) ||
      item.address.toLowerCase().includes(q) ||
      item.chain.toLowerCase().includes(q) ||
      (item.note || '').toLowerCase().includes(q)
    );
  });

  const handleExportWatchlist = () => {
    downloadCsv(
      'trustanchor-watchlist.csv',
      ['Label', 'Chain', 'Type', 'Symbol', 'Address', 'Note', 'Added At'],
      filteredWatchlist.map((w) => [w.label, w.chain, w.kind, w.symbol || '', w.address, w.note || '', w.addedAt])
    );
  };

  // Safe unit conversions
  const numEth = Number(ethAmount);
  const gweiVal = Number.isFinite(numEth) && ethAmount !== '' ? (numEth * 1e9).toLocaleString('en-US', { maximumFractionDigits: 4 }) : '—';
  const weiVal = Number.isFinite(numEth) && ethAmount !== '' ? Math.round(numEth * 1e18).toLocaleString('en-US') : '—';

  const numSol = Number(solAmount);
  const lamportsVal = Number.isFinite(numSol) && solAmount !== '' ? Math.round(numSol * 1e9).toLocaleString('en-US') : '—';

  const decInt = Math.max(0, Math.min(36, parseInt(tokenDecimals, 10) || 0));
  let formattedTokenUnit = '—';
  if (/^\d+$/.test(rawTokenAmount.trim())) {
    try {
      const rawBig = BigInt(rawTokenAmount.trim());
      if (decInt === 0) {
        formattedTokenUnit = rawBig.toLocaleString('en-US');
      } else {
        const base = BigInt(10) ** BigInt(decInt);
        const whole = rawBig / base;
        const frac = (rawBig % base).toString().padStart(decInt, '0').replace(/0+$/, '');
        formattedTokenUnit = frac ? `${whole.toLocaleString('en-US')}.${frac}` : whole.toLocaleString('en-US');
      }
    } catch {
      formattedTokenUnit = 'Invalid integer';
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Chain &amp; Wallet
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Verify smart contracts before interacting, check live Ethereum or Solana wallet balances, and convert token units accurately.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg self-start sm:self-auto">
          {([
            { id: 'contract', label: 'Contract check' },
            { id: 'wallet', label: 'Wallet balance' },
            { id: 'converter', label: 'Unit converter' },
          ] as const).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setMode(tab.id);
                setError('');
              }}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                mode === tab.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {mode === 'converter' ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <ArrowLeftRight className="h-4 w-4 text-teal-700 dark:text-teal-400" />
              <span>Ether / Gwei / Wei</span>
            </div>
            <div>
              <label htmlFor="eth-unit" className="block text-xs text-slate-500 dark:text-slate-400 mb-1.5">
                ETH amount
              </label>
              <input
                id="eth-unit"
                type="number"
                step="any"
                value={ethAmount}
                onChange={(e) => setEthAmount(e.target.value)}
                className="w-full px-3 py-2 rounded-lg text-sm font-mono tabular-nums bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">Gwei</span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100 text-right">{gweiVal}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">Wei</span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100 text-right break-all">{weiVal}</span>
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <ArrowLeftRight className="h-4 w-4 text-teal-700 dark:text-teal-400" />
              <span>SOL / Lamports</span>
            </div>
            <div>
              <label htmlFor="sol-unit" className="block text-xs text-slate-500 dark:text-slate-400 mb-1.5">
                SOL amount
              </label>
              <input
                id="sol-unit"
                type="number"
                step="any"
                value={solAmount}
                onChange={(e) => setSolAmount(e.target.value)}
                className="w-full px-3 py-2 rounded-lg text-sm font-mono tabular-nums bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">Lamports</span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100 text-right break-all">{lamportsVal}</span>
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <ArrowLeftRight className="h-4 w-4 text-teal-700 dark:text-teal-400" />
              <span>Raw token units</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label htmlFor="raw-token" className="block text-xs text-slate-500 dark:text-slate-400 mb-1.5">
                  Raw integer
                </label>
                <input
                  id="raw-token"
                  type="text"
                  value={rawTokenAmount}
                  onChange={(e) => setRawTokenAmount(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg text-sm font-mono tabular-nums bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="token-dec" className="block text-xs text-slate-500 dark:text-slate-400 mb-1.5">
                  Decimals
                </label>
                <input
                  id="token-dec"
                  type="number"
                  min={0}
                  max={36}
                  value={tokenDecimals}
                  onChange={(e) => setTokenDecimals(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg text-sm font-mono tabular-nums bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
            <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">Human amount</span>
                <span className="font-mono font-semibold tabular-nums text-teal-700 dark:text-teal-400 text-right break-all">
                  {formattedTokenUnit}
                </span>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          {/* Query Form */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-slate-500 dark:text-slate-400">Network</span>
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                {(['EVM', 'Solana'] as const).map((net) => (
                  <button
                    key={net}
                    type="button"
                    onClick={() => {
                      setChain(net);
                      setError('');
                      if (mode === 'contract') {
                        const defaultAddr =
                          net === 'EVM'
                            ? '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48'
                            : 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
                        setAddress(defaultAddr);
                        fetchContract(net, defaultAddr);
                      } else {
                        setAddress('');
                        setTokenFilterAddr(
                          net === 'EVM'
                            ? '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48'
                            : 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
                        );
                      }
                    }}
                    className={`py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      chain === net
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {net === 'EVM' ? 'Ethereum' : 'Solana'}
                  </button>
                ))}
              </div>
            </div>

            <form onSubmit={handleLookupSubmit} className="space-y-4">
              <div>
                <label htmlFor="chain-addr" className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                  {mode === 'wallet' ? 'Wallet address' : 'Contract or mint address'}
                </label>
                <input
                  id="chain-addr"
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder={chain === 'EVM' ? '0x...' : 'Base58 address...'}
                  className="w-full px-3 py-2.5 rounded-lg text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
                />
              </div>

              {mode === 'wallet' && (
                <div>
                  <label htmlFor="optional-token" className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                    Optional token contract to check
                  </label>
                  <input
                    id="optional-token"
                    type="text"
                    value={tokenFilterAddr}
                    onChange={(e) => setTokenFilterAddr(e.target.value)}
                    placeholder="Leave blank for native balance only"
                    className="w-full px-3 py-2.5 rounded-lg text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={isLoading}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg text-sm font-semibold bg-teal-700 hover:bg-teal-800 dark:bg-teal-500 dark:hover:bg-teal-400 text-white dark:text-slate-950 transition-colors disabled:opacity-60 whitespace-nowrap"
              >
                <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />
                <span>{isLoading ? 'Querying...' : mode === 'wallet' ? 'Check balance' : 'Verify address'}</span>
              </button>
            </form>

            {mode === 'contract' && (
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Reference contracts</p>
                <div className="space-y-1">
                  {QUICK_CONTRACTS.map((item) => (
                    <button
                      key={item.address}
                      type="button"
                      onClick={() => {
                        setChain(item.chain);
                        setAddress(item.address);
                        fetchContract(item.chain, item.address);
                      }}
                      className="w-full text-left px-2.5 py-2 rounded-lg text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors flex items-center justify-between gap-2"
                    >
                      <span className="truncate font-medium">{item.label}</span>
                      <span className="font-mono text-slate-400 shrink-0">
                        {item.address.slice(0, 6)}…{item.address.slice(-4)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Lookup Result Panel */}
          <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
            {isLoading ? (
              <div className="space-y-4 animate-pulse py-6">
                <div className="h-6 w-48 bg-slate-200 dark:bg-slate-800 rounded" />
                <div className="grid grid-cols-2 gap-4">
                  <div className="h-20 bg-slate-100 dark:bg-slate-800/60 rounded-lg" />
                  <div className="h-20 bg-slate-100 dark:bg-slate-800/60 rounded-lg" />
                </div>
                <div className="h-24 bg-slate-100 dark:bg-slate-800/40 rounded-lg" />
              </div>
            ) : error ? (
              <div className="py-12 text-center space-y-2">
                <AlertCircle className="h-7 w-7 text-red-600 dark:text-red-400 mx-auto" />
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Lookup failed</p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">{error}</p>
              </div>
            ) : mode === 'contract' && contractInfo ? (
              <>
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {contractInfo.network} · {contractInfo.entityType} · {contractInfo.source === 'live-rpc' ? 'Live RPC' : 'Reference fallback'}
                    </p>
                    <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                      {contractInfo.name} {contractInfo.symbol ? `(${contractInfo.symbol})` : ''}
                    </h2>
                    <p className="text-xs font-mono text-slate-500 dark:text-slate-400 break-all">
                      {contractInfo.contractAddress}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleCopy(contractInfo.contractAddress, 'result-addr')}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      {copiedKey === 'result-addr' ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedKey === 'result-addr' ? 'Copied' : 'Copy'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSaveLabel(contractInfo.name);
                        setShowSaveForm((prev) => !prev);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-teal-700 hover:bg-teal-800 dark:bg-teal-500 dark:hover:bg-teal-400 text-white dark:text-slate-950 whitespace-nowrap"
                    >
                      <BookmarkPlus className="h-3.5 w-3.5" />
                      <span>Save</span>
                    </button>
                  </div>
                </div>

                {showSaveForm && (
                  <form onSubmit={handleSaveCurrent} className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                    <div>
                      <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Label</label>
                      <input
                        type="text"
                        required
                        value={saveLabel}
                        onChange={(e) => setSaveLabel(e.target.value)}
                        placeholder="e.g. USDC Treasury"
                        className="w-full px-3 py-2 rounded-md text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Note (optional)</label>
                      <input
                        type="text"
                        value={saveNote}
                        onChange={(e) => setSaveNote(e.target.value)}
                        placeholder="Invoice payment token"
                        className="w-full px-3 py-2 rounded-md text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <button
                      type="submit"
                      className="py-2 px-4 rounded-md text-xs font-semibold bg-teal-700 dark:bg-teal-500 text-white dark:text-slate-950 whitespace-nowrap"
                    >
                      Save to watchlist
                    </button>
                  </form>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border-t border-slate-200 dark:border-slate-800 pt-5">
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Total supply</p>
                    <p className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 break-all">
                      {contractInfo.totalSupply
                        ? Number(contractInfo.totalSupply).toLocaleString('en-US', { maximumFractionDigits: 2 })
                        : '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Decimals</p>
                    <p className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {contractInfo.decimals ?? '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Native balance</p>
                    <p className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {contractInfo.nativeBalance || '—'}
                    </p>
                  </div>
                </div>

                {contractInfo.additionalInfo && (
                  <dl className="border-t border-slate-200 dark:border-slate-800 pt-4 divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                    {Object.entries(contractInfo.additionalInfo).map(([key, val]) => (
                      <div key={key} className="py-2.5 flex justify-between gap-4">
                        <dt className="text-slate-500 dark:text-slate-400 capitalize">
                          {key.replace(/([A-Z])/g, ' $1')}
                        </dt>
                        <dd className="font-mono text-slate-900 dark:text-slate-100 text-right break-all">
                          {String(val)}
                        </dd>
                      </div>
                    ))}
                    {contractInfo.gateway && (
                      <div className="py-2.5 flex justify-between gap-4">
                        <dt className="text-slate-500 dark:text-slate-400">RPC gateway</dt>
                        <dd className="font-mono text-slate-900 dark:text-slate-100">{contractInfo.gateway}</dd>
                      </div>
                    )}
                    <div className="py-2.5 flex justify-between gap-4">
                      <dt className="text-slate-500 dark:text-slate-400">Updated</dt>
                      <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {new Date(contractInfo.lastUpdated).toLocaleTimeString()}
                      </dd>
                    </div>
                  </dl>
                )}
              </>
            ) : mode === 'wallet' && walletInfo ? (
              <>
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <p className="text-xs text-slate-500 dark:text-slate-400">{walletInfo.network} · Wallet balance</p>
                    <h2 className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {walletInfo.nativeBalance} {walletInfo.nativeSymbol}
                    </h2>
                    <p className="text-xs font-mono text-slate-500 dark:text-slate-400 break-all">
                      {walletInfo.address}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSaveLabel(`${walletInfo.nativeSymbol} Wallet`);
                      setShowSaveForm((prev) => !prev);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-teal-700 hover:bg-teal-800 dark:bg-teal-500 dark:hover:bg-teal-400 text-white dark:text-slate-950 whitespace-nowrap shrink-0"
                  >
                    <BookmarkPlus className="h-3.5 w-3.5" />
                    <span>Save wallet</span>
                  </button>
                </div>

                {showSaveForm && (
                  <form onSubmit={handleSaveCurrent} className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                    <div>
                      <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Label</label>
                      <input
                        type="text"
                        required
                        value={saveLabel}
                        onChange={(e) => setSaveLabel(e.target.value)}
                        className="w-full px-3 py-2 rounded-md text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Note</label>
                      <input
                        type="text"
                        value={saveNote}
                        onChange={(e) => setSaveNote(e.target.value)}
                        className="w-full px-3 py-2 rounded-md text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <button
                      type="submit"
                      className="py-2 px-4 rounded-md text-xs font-semibold bg-teal-700 dark:bg-teal-500 text-white dark:text-slate-950"
                    >
                      Save
                    </button>
                  </form>
                )}

                {walletInfo.tokenBalance !== undefined && (
                  <div className="border-t border-slate-200 dark:border-slate-800 pt-5">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Token balance</p>
                    <p className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {walletInfo.tokenBalance} {walletInfo.tokenSymbol}
                    </p>
                    <p className="text-xs font-mono text-slate-500 dark:text-slate-400 break-all mt-0.5">
                      {walletInfo.tokenAddress}
                    </p>
                  </div>
                )}
              </>
            ) : (
              <div className="py-14 text-center text-sm text-slate-500 dark:text-slate-400">
                Enter an {chain === 'EVM' ? 'Ethereum' : 'Solana'} address on the left to inspect its live on-chain state.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Watchlist Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
        <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Saved watchlist ({filteredWatchlist.length})
          </h2>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={watchSearch}
              onChange={(e) => setWatchSearch(e.target.value)}
              placeholder="Search watchlist..."
              className="px-3 py-1.5 rounded-lg text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
            />
            {filteredWatchlist.length > 0 && (
              <button
                type="button"
                onClick={handleExportWatchlist}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export CSV</span>
              </button>
            )}
          </div>
        </div>

        {filteredWatchlist.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            No saved contracts or wallets match your search.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 text-left">
                  <th className="py-3 px-5 font-medium">Label</th>
                  <th className="py-3 px-4 font-medium">Network</th>
                  <th className="py-3 px-4 font-medium">Address</th>
                  <th className="py-3 px-4 font-medium">Note</th>
                  <th className="py-3 px-5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredWatchlist.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                    <td className="py-3 px-5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => {
                          setChain(item.chain);
                          setAddress(item.address);
                          if (item.kind === 'wallet') {
                            setMode('wallet');
                            fetchWallet(item.chain, item.address, '');
                          } else {
                            setMode('contract');
                            fetchContract(item.chain, item.address);
                          }
                        }}
                        className="font-medium text-slate-900 dark:text-slate-100 hover:text-teal-700 dark:hover:text-teal-400"
                      >
                        {item.label}
                      </button>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {item.chain} · {item.kind === 'wallet' ? 'Wallet' : 'Contract'}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {item.address.slice(0, 10)}…{item.address.slice(-6)}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400 max-w-xs truncate">
                      {item.note || '—'}
                    </td>
                    <td className="py-3 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleCopy(item.address, item.id)}
                          className="p-1.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                          aria-label="Copy address"
                        >
                          {copiedKey === item.id ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteWatchItem(item.id)}
                          className="p-1.5 rounded text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                          aria-label="Remove from watchlist"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
