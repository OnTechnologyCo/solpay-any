import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { CONFIG, ROOT_DIR, SUPPORTED_FIATS, PAY_TOKENS } from './config.js';
import { getCoinGeckoTier, buildCheckoutQuote, checkShopperWalletBalances } from './checkout.js';

const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

const ACTIONS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Action-Version, X-Blockchain-Ids',
  'X-Action-Version': '2.1.3',
  'X-Blockchain-Ids': 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp',
};

function sendJson(res, status, data, extra = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra });
  res.end(JSON.stringify(data));
}

export function createServer() {
  return http.createServer(async (req, res) => {
    const origin = `http://${req.headers.host || `${CONFIG.host}:${CONFIG.port}`}`;
    const u = new URL(req.url || '/', origin);
    const p = u.pathname;
    const m = req.method || 'GET';

    if (m === 'OPTIONS') {
      res.writeHead(204, ACTIONS_HEADERS);
      res.end();
      return;
    }

    try {
      if (p === '/api/health' && m === 'GET') {
        return sendJson(res, 200, {
          ok: true,
          name: 'SolPay Any',
          version: '1.0.0',
          coingeckoTier: getCoinGeckoTier(),
          defaultMerchant: CONFIG.defaultMerchant,
          fiats: SUPPORTED_FIATS,
          tokens: PAY_TOKENS,
          attribution: { text: 'Live FX & Solana Token Prices Powered by CoinGecko API', url: 'https://www.coingecko.com/en/api' },
        });
      }

      if (p === '/api/quote' && m === 'GET') {
        const data = await buildCheckoutQuote({
          merchant: u.searchParams.get('merchant') || CONFIG.defaultMerchant,
          item: u.searchParams.get('item') || 'Specialty Coffee & Croissant',
          fiatCurrency: u.searchParams.get('currency') || 'krw',
          fiatAmount: Number(u.searchParams.get('amount') || 15000),
          payToken: u.searchParams.get('token') || 'JUP',
        });
        return sendJson(res, 200, data);
      }

      if (p === '/api/wallet-balances' && m === 'GET') {
        const addr = u.searchParams.get('address') || '';
        return sendJson(res, 200, await checkShopperWalletBalances(addr));
      }

      // Solana Actions / Blinks spec for 1-click social checkout
      if (p === '/actions.json' && m === 'GET') {
        return sendJson(res, 200, { rules: [{ pathPattern: '/api/actions/pay', apiPath: '/api/actions/pay' }] }, ACTIONS_HEADERS);
      }

      if (p === '/api/actions/pay' && m === 'GET') {
        const q = await buildCheckoutQuote({
          merchant: u.searchParams.get('merchant') || CONFIG.defaultMerchant,
          item: u.searchParams.get('item') || 'Coffee Checkout',
          fiatCurrency: u.searchParams.get('currency') || 'usd',
          fiatAmount: Number(u.searchParams.get('amount') || 12),
          payToken: u.searchParams.get('token') || 'JUP',
        });
        return sendJson(
          res,
          200,
          {
            type: 'action',
            icon: `${origin}/icon.svg`,
            title: `Pay ${q.merchant.fiatSymbol}${q.merchant.fiatAmount} ${q.merchant.fiatCurrency} — ${q.merchant.item}`,
            description: `Settles $${q.merchant.settlementUsdc} USDC to merchant. Pay ${q.payment.amountToPay} ${q.payment.symbol} (${q.safety.headline}). Live rates powered by CoinGecko API.`,
            label: `Pay ${q.payment.amountToPay} ${q.payment.symbol}`,
            links: {
              actions: [
                { label: `Pay with ${q.payment.symbol} (${q.payment.amountToPay})`, href: `${origin}/api/actions/pay?token=${encodeURIComponent(q.payment.symbol)}&amount=${q.merchant.fiatAmount}&currency=${q.merchant.fiatCurrency.toLowerCase()}` },
                { label: 'Pay with SOL', href: `${origin}/api/actions/pay?token=SOL&amount=${q.merchant.fiatAmount}&currency=${q.merchant.fiatCurrency.toLowerCase()}` },
                { label: 'Pay with USDC', href: `${origin}/api/actions/pay?token=USDC&amount=${q.merchant.fiatAmount}&currency=${q.merchant.fiatCurrency.toLowerCase()}` },
              ],
            },
          },
          ACTIONS_HEADERS
        );
      }

      const rel = p === '/' ? 'index.html' : p.replace(/^\/+/, '');
      const full = path.normalize(path.join(PUBLIC_DIR, rel));
      if (full.startsWith(PUBLIC_DIR) && fs.existsSync(full) && fs.statSync(full).isFile()) {
        res.writeHead(200, { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream' });
        fs.createReadStream(full).pipe(res);
        return;
      }

      sendJson(res, 404, { error: 'Not found' });
    } catch (e) {
      sendJson(res, 400, { error: e.message || 'Checkout error' });
    }
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
if (isMain) {
  const srv = createServer();
  srv.listen(CONFIG.port, CONFIG.host, () => {
    console.log(`\n  SolPay Any v1.0.0 running at http://${CONFIG.host}:${CONFIG.port}`);
    console.log(`  - Solana Pay Checkout : http://${CONFIG.host}:${CONFIG.port}/`);
    console.log(`  - Solana Actions URL  : http://${CONFIG.host}:${CONFIG.port}/api/actions/pay`);
    console.log(`  - CoinGecko API Tier  : ${getCoinGeckoTier()} (Powered by CoinGecko API)\n`);
  });
}
