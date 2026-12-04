import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');

function loadDotEnv() {
  const envPath = path.join(ROOT_DIR, '.env');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const eq = t.indexOf('=');
    if (eq <= 0) continue;
    const k = t.slice(0, eq).trim();
    let v = t.slice(eq + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (!(k in process.env)) process.env[k] = v;
  }
}
loadDotEnv();

export const CONFIG = {
  port: Number(process.env.PORT) || 3860,
  host: process.env.HOST || '127.0.0.1',
  coingeckoProKey: (process.env.COINGECKO_PRO_API_KEY || '').trim(),
  coingeckoDemoKey: (process.env.COINGECKO_DEMO_API_KEY || '').trim(),
  solanaRpcUrl: (process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com').trim(),
  defaultMerchant: (process.env.DEFAULT_MERCHANT_ADDRESS || '3VdRemV8svZY9nW2aYDYzcYhWLk7QagDauGnKx2jRVhH').trim(),
};

export const SUPPORTED_FIATS = [
  { code: 'usd', label: 'USD ($)', symbol: '$' },
  { code: 'krw', label: 'KRW (₩)', symbol: '₩' },
  { code: 'eur', label: 'EUR (€)', symbol: '€' },
  { code: 'jpy', label: 'JPY (¥)', symbol: '¥' },
  { code: 'gbp', label: 'GBP (£)', symbol: '£' },
  { code: 'cad', label: 'CAD ($)', symbol: 'C$' },
  { code: 'aud', label: 'AUD ($)', symbol: 'A$' },
  { code: 'sgd', label: 'SGD ($)', symbol: 'S$' },
  { code: 'php', label: 'PHP (₱)', symbol: '₱' },
];

export const PAY_TOKENS = [
  { symbol: 'USDC', name: 'USD Coin', mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', coingeckoId: 'usd-coin', decimals: 6, isNativeSol: false },
  { symbol: 'SOL', name: 'Solana', mint: 'So11111111111111111111111111111111111111112', coingeckoId: 'solana', decimals: 9, isNativeSol: true },
  { symbol: 'JUP', name: 'Jupiter', mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', coingeckoId: 'jupiter-exchange-solana', decimals: 6, isNativeSol: false },
  { symbol: 'BONK', name: 'Bonk', mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', coingeckoId: 'bonk', decimals: 5, isNativeSol: false },
  { symbol: 'WIF', name: 'dogwifhat', mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm', coingeckoId: 'dogwifcoin', decimals: 6, isNativeSol: false },
  { symbol: 'PYTH', name: 'Pyth Network', mint: 'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3', coingeckoId: 'pyth-network', decimals: 6, isNativeSol: false },
  { symbol: 'RAY', name: 'Raydium', mint: '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R', coingeckoId: 'raydium', decimals: 6, isNativeSol: false },
  { symbol: 'ORCA', name: 'Orca', mint: 'orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE', coingeckoId: 'orca', decimals: 6, isNativeSol: false },
];

export function isSolanaAddress(addr) {
  return typeof addr === 'string' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr.trim());
}

export function findPayToken(input) {
  const clean = String(input || '').trim();
  const up = clean.toUpperCase();
  const known = PAY_TOKENS.find((t) => t.symbol === up || t.mint === clean);
  if (known) return known;
  if (isSolanaAddress(clean)) {
    return { symbol: clean.slice(0, 6), name: clean, mint: clean, coingeckoId: null, decimals: null, isNativeSol: false };
  }
  return null;
}
