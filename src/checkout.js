import QRCode from 'qrcode';
import { CONFIG, SUPPORTED_FIATS, PAY_TOKENS, findPayToken, isSolanaAddress } from './config.js';

const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const SPL_TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const cache = new Map();
const inflight = new Map();
let paceChain = Promise.resolve();
let lastCall = 0;
let rpcSeq = 1;

export function getCoinGeckoTier() {
  if (CONFIG.coingeckoProKey) return 'pro-analyst';
  if (CONFIG.coingeckoDemoKey) return 'demo';
  return 'public';
}

function pace() {
  const minGap = CONFIG.coingeckoProKey ? 120 : 550;
  paceChain = paceChain.then(async () => {
    const w = Math.max(0, lastCall + minGap - Date.now());
    if (w > 0) await new Promise((r) => setTimeout(r, w));
    lastCall = Date.now();
  });
  return paceChain;
}

async function fetchJson(url, headers = {}, ttlMs = 35000, usePacer = true) {
  const hit = cache.get(url);
  if (hit && Date.now() < hit.exp) return { ...hit.val, cached: true };
  if (inflight.has(url)) return inflight.get(url);

  const run = (async () => {
    let lastErr;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (usePacer) await pace();
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 12000);
      try {
        const res = await fetch(url, {
          headers: { Accept: 'application/json', 'User-Agent': 'SolPay-Any/1.0.0', ...headers },
          signal: ctrl.signal,
        });
        clearTimeout(t);
        if (res.status === 429 && attempt < 2) {
          await new Promise((r) => setTimeout(r, (attempt + 1) * 2000));
          continue;
        }
        if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).hostname}`);
        const data = await res.json();
        const val = { data, endpoint: url, fetchedAt: new Date().toISOString() };
        if (ttlMs > 0) {
          cache.set(url, { val, exp: Date.now() + ttlMs });
          if (cache.size > 200) cache.delete(cache.keys().next().value);
        }
        return val;
      } catch (e) {
        clearTimeout(t);
        lastErr = e;
      }
    }
    throw lastErr;
  })();

  inflight.set(url, run);
  try {
    return await run;
  } finally {
    inflight.delete(url);
  }
}

function cgMarketBase() {
  if (CONFIG.coingeckoProKey) return { base: 'https://pro-api.coingecko.com/api/v3', headers: { 'x-cg-pro-api-key': CONFIG.coingeckoProKey } };
  return { base: 'https://api.coingecko.com/api/v3', headers: CONFIG.coingeckoDemoKey ? { 'x-cg-demo-api-key': CONFIG.coingeckoDemoKey } : {} };
}

function cgOnchainBase() {
  if (CONFIG.coingeckoProKey) return { base: 'https://pro-api.coingecko.com/api/v3/onchain', headers: { 'x-cg-pro-api-key': CONFIG.coingeckoProKey } };
  return { base: 'https://api.geckoterminal.com/api/v2', headers: {} };
}

async function solanaRpc(method, params) {
  const res = await fetch(CONFIG.solanaRpcUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: rpcSeq++, method, params }),
  });
  if (!res.ok) throw new Error(`Solana RPC HTTP ${res.status}`);
  const j = await res.json();
  if (j.error) throw new Error(j.error.message || 'Solana RPC error');
  return j.result;
}

/**
 * Fetch live USD -> 9 Fiat FX rates directly from CoinGecko /simple/price?ids=usd-coin&vs_currencies=...
 * One single lightweight CoinGecko call gives exact live USD/KRW/EUR/JPY/GBP/CAD/AUD/SGD/PHP rates!
 */
export async function getLiveFiatRates() {
  const { base, headers } = cgMarketBase();
  const vs = SUPPORTED_FIATS.map((f) => f.code).join(',');
  const ids = PAY_TOKENS.map((t) => t.coingeckoId).filter(Boolean).join(',');
  const res = await fetchJson(`${base}/simple/price?ids=${encodeURIComponent(ids)}&vs_currencies=${encodeURIComponent(vs)}`, headers, 40000);
  const usdcRates = res.data?.['usd-coin'] || {};
  return {
    fxPerUsd: usdcRates,
    tokenPrices: res.data,
    endpoint: res.endpoint,
    fetchedAt: res.fetchedAt,
  };
}

/**
 * Build a complete consumer-friendly Solana Pay Any-Token Checkout quote:
 *  - Converts merchant's local fiat price (e.g., ₩15,000 KRW or €19.90 EUR) to USDC settlement amount via CoinGecko
 *  - Computes exact customer token amount (SOL, JUP, BONK, WIF, or ANY Solana mint)
 *  - Verifies live Solana DEX liquidity via CoinGecko Onchain API (protects both merchant & shopper!)
 *  - Verifies real Jupiter conversion route to merchant USDC
 *  - Generates a scannable ISO Solana Pay QR code (`solana:<merchant>?amount=...&spl-token=...`)
 */
export async function buildCheckoutQuote({
  merchant = CONFIG.defaultMerchant,
  item = 'Specialty Latte & Pastry',
  fiatCurrency = 'usd',
  fiatAmount = 15,
  payToken = 'JUP',
} = {}) {
  const merchantAddr = String(merchant || CONFIG.defaultMerchant).trim();
  if (!isSolanaAddress(merchantAddr)) throw new Error('Merchant address must be a valid Solana wallet address.');

  const fiatCode = String(fiatCurrency || 'usd').toLowerCase();
  const fiatInfo = SUPPORTED_FIATS.find((f) => f.code === fiatCode);
  if (!fiatInfo) throw new Error(`Unsupported currency "${fiatCurrency}".`);

  const amountFiat = Math.max(0.01, Number(fiatAmount) || 15);
  const tok = findPayToken(payToken);
  if (!tok) throw new Error(`Unknown Solana token "${payToken}". Choose a token or paste any Solana mint address.`);

  const { base: onchainBase, headers: onchainHeaders } = cgOnchainBase();
  const [rates, onchainRes] = await Promise.all([
    getLiveFiatRates(),
    fetchJson(`${onchainBase}/networks/solana/tokens/${encodeURIComponent(tok.mint)}`, onchainHeaders, 40000).catch(() => null),
  ]);

  const fxPerUsd = Number(rates.fxPerUsd?.[fiatCode] || (fiatCode === 'usd' ? 1 : 0));
  if (!fxPerUsd || fxPerUsd <= 0) throw new Error(`Live CoinGecko FX rate unavailable for ${fiatCode.toUpperCase()}.`);

  const settlementUsd = Number((amountFiat / fxPerUsd).toFixed(4));
  const tokAttrs = onchainRes?.data?.data?.attributes || {};
  const symbol = tokAttrs.symbol || tok.symbol;
  const name = tokAttrs.name || tok.name;
  const liquidityUsd = Number(tokAttrs.total_reserve_in_usd || 0);

  // Determine token price in USD from CoinGecko Market or Onchain
  const marketPxUsd = tok.coingeckoId ? Number(rates.tokenPrices?.[tok.coingeckoId]?.usd || 0) : 0;
  const onchainPxUsd = Number(tokAttrs.price_usd || 0);
  const tokenPriceUsd = marketPxUsd || onchainPxUsd;
  if (!tokenPriceUsd || tokenPriceUsd <= 0) {
    throw new Error(`Could not obtain live CoinGecko price for ${symbol}.`);
  }

  let decimals = tok.decimals;
  if (decimals == null) {
    const info = await solanaRpc('getAccountInfo', [tok.mint, { encoding: 'jsonParsed' }]).catch(() => null);
    decimals = Number(info?.value?.data?.parsed?.info?.decimals ?? 6);
  }

  const estimatedPayUi = settlementUsd / tokenPriceUsd;
  let exactPayUi = estimatedPayUi;
  let swapRoute = [];
  let priceImpactPct = 0;
  let jupiterQuoted = false;

  // If paying with non-USDC token, get a live Jupiter route quote (Customer Token -> Merchant USDC)
  if (tok.mint !== USDC_MINT) {
    const rawIn = Math.max(1, Math.round(estimatedPayUi * Math.pow(10, decimals)));
    const jupUrl = `https://lite-api.jup.ag/swap/v1/quote?inputMint=${encodeURIComponent(tok.mint)}&outputMint=${USDC_MINT}&amount=${rawIn}&slippageBps=50`;
    try {
      const q = await fetchJson(jupUrl, {}, 12000, false);
      const outUsdc = Number(q.data?.outAmount || 0) / 1e6;
      if (outUsdc > 0) {
        // Scale input slightly if route settles slightly less than exact merchant USDC target
        const ratio = settlementUsd / outUsdc;
        exactPayUi = estimatedPayUi * Math.max(0.95, Math.min(1.08, ratio));
        priceImpactPct = Number((Number(q.data?.priceImpactPct || 0) * 100).toFixed(3));
        swapRoute = Array.from(new Set((q.data?.routePlan || []).map((r) => r?.swapInfo?.label).filter(Boolean)));
        jupiterQuoted = true;
      }
    } catch {}
  }

  const displayDecimals = exactPayUi >= 100 ? 2 : exactPayUi >= 1 ? 4 : 6;
  const roundedPayUi = Number(exactPayUi.toFixed(displayDecimals));

  // Simple, jargon-free liquidity safety check for everyday shoppers
  const liqRatio = settlementUsd > 0 ? liquidityUsd / settlementUsd : 0;
  let safetyStatus = 'READY';
  let safetyHeadline = `Safe to pay with ${symbol}`;
  let safetyNote =
    tok.mint === USDC_MINT
      ? 'Direct USDC settlement — zero swap slippage.'
      : `Plenty of Solana DEX liquidity ($${Math.round(liquidityUsd).toLocaleString()}) to convert cleanly into $${settlementUsd.toFixed(2)} USDC for the merchant.`;

  if (tok.mint !== USDC_MINT && (liquidityUsd < 10000 || liqRatio < 20)) {
    safetyStatus = 'WARNING';
    safetyHeadline = `Low liquidity for ${symbol}`;
    safetyNote = `Available liquidity ($${Math.round(liquidityUsd).toLocaleString()}) is thin relative to this payment. Pick SOL, USDC, or JUP for a better rate.`;
  } else if (priceImpactPct > 2.0) {
    safetyStatus = 'WARNING';
    safetyHeadline = `High swap slippage (${priceImpactPct}%)`;
    safetyNote = `Converting ${symbol} right now costs ${priceImpactPct}% slippage. Consider another token.`;
  }

  // Standard Solana Pay Transfer Request URI (scannable by Phantom, Solflare, Backpack!)
  const params = new URLSearchParams();
  params.set('amount', String(roundedPayUi));
  if (!tok.isNativeSol) params.set('spl-token', tok.mint);
  params.set('label', 'SolPay Any Checkout');
  params.set('message', `${item} (${fiatInfo.symbol}${amountFiat} ${fiatCode.toUpperCase()})`);
  const solanaPayUri = `solana:${merchantAddr}?${params.toString()}`;

  const qrSvg = await QRCode.toString(solanaPayUri, {
    type: 'svg',
    margin: 1,
    width: 240,
    color: { dark: '#0f172a', light: '#ffffff' },
  });

  return {
    generatedAt: new Date().toISOString(),
    merchant: {
      address: merchantAddr,
      item: String(item || 'Checkout'),
      fiatCurrency: fiatCode.toUpperCase(),
      fiatSymbol: fiatInfo.symbol,
      fiatAmount: amountFiat,
      fxPerUsd,
      settlementUsdc: Number(settlementUsd.toFixed(2)),
    },
    payment: {
      symbol,
      name,
      mint: tok.mint,
      decimals,
      isNativeSol: Boolean(tok.isNativeSol),
      tokenPriceUsd,
      amountToPay: roundedPayUi,
      liquidityUsd: Math.round(liquidityUsd),
      priceImpactPct,
      jupiterQuoted,
      swapRoute,
    },
    safety: {
      status: safetyStatus,
      headline: safetyHeadline,
      note: safetyNote,
    },
    solanaPay: {
      uri: solanaPayUri,
      qrSvg,
    },
    sources: [rates.endpoint, onchainRes?.endpoint].filter(Boolean),
    attribution: {
      text: 'Live FX & Solana Token Prices Powered by CoinGecko API',
      url: 'https://www.coingecko.com/en/api',
      tier: getCoinGeckoTier(),
    },
  };
}

/**
 * Check a connected shopper's Solana wallet balances so the UI shows which tokens they can pay with immediately.
 */
export async function checkShopperWalletBalances(walletAddress) {
  const addr = String(walletAddress || '').trim();
  if (!isSolanaAddress(addr)) throw new Error('Invalid Solana wallet address.');
  const [bal, spl] = await Promise.all([
    solanaRpc('getBalance', [addr]),
    solanaRpc('getTokenAccountsByOwner', [addr, { programId: SPL_TOKEN_PROGRAM }, { encoding: 'jsonParsed' }]),
  ]);

  const balances = {
    So11111111111111111111111111111111111111112: Number(((bal?.value || 0) / 1e9).toFixed(6)),
  };
  for (const acc of spl?.value || []) {
    const info = acc?.account?.data?.parsed?.info;
    if (!info) continue;
    const amt = Number(info.tokenAmount?.uiAmount || 0);
    if (amt > 0) balances[info.mint] = (balances[info.mint] || 0) + amt;
  }
  return { walletAddress: addr, balances, fetchedAt: new Date().toISOString() };
}
