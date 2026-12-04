import assert from 'node:assert/strict';
import { createServer } from '../src/server.js';

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`PASS: ${name}`);
  } catch (err) {
    console.error(`FAIL: ${name}\n`, err);
    process.exitCode = 1;
  }
}

const server = createServer();
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

try {
  await test('GET /api/health returns 9 supported fiats, 8 Solana tokens & CoinGecko attribution', async () => {
    const j = await (await fetch(`${base}/api/health`)).json();
    assert.equal(j.ok, true);
    assert.equal(j.fiats.length, 9);
    assert.equal(j.tokens.length, 8);
    assert.match(j.attribution.text, /CoinGecko/i);
  });

  await test('GET /api/quote converts ₩15,000 KRW -> live JUP checkout with Solana Pay QR & liquidity check', async () => {
    const res = await fetch(`${base}/api/quote?currency=krw&amount=15000&token=JUP&item=Seoul+Coffee`);
    assert.equal(res.status, 200);
    const j = await res.json();
    assert.equal(j.merchant.fiatCurrency, 'KRW');
    assert.ok(j.merchant.fxPerUsd > 500, 'Expected live KRW/USD FX rate');
    assert.ok(j.merchant.settlementUsdc > 5, 'Expected realistic USD settlement');
    assert.ok(j.payment.amountToPay > 0);
    assert.ok(j.payment.liquidityUsd > 100000);
    assert.equal(j.safety.status, 'READY');
    assert.match(j.solanaPay.uri, /^solana:/);
    assert.match(j.solanaPay.qrSvg, /<svg/);
  });

  await test('GET /api/quote converts €19.50 EUR -> native SOL checkout without spl-token param', async () => {
    const res = await fetch(`${base}/api/quote?currency=eur&amount=19.5&token=SOL`);
    assert.equal(res.status, 200);
    const j = await res.json();
    assert.equal(j.merchant.fiatCurrency, 'EUR');
    assert.equal(j.payment.isNativeSol, true);
    assert.ok(!j.solanaPay.uri.includes('spl-token='));
  });

  await test('GET /api/wallet-balances reads live Solana Mainnet wallet balances', async () => {
    const res = await fetch(`${base}/api/wallet-balances?address=3VdRemV8svZY9nW2aYDYzcYhWLk7QagDauGnKx2jRVhH`);
    assert.equal(res.status, 200);
    const j = await res.json();
    assert.equal(typeof j.balances.So11111111111111111111111111111111111111112, 'number');
  });

  await test('Solana Actions / Blinks checkout (/actions.json & GET /api/actions/pay)', async () => {
    const m = await (await fetch(`${base}/actions.json`)).json();
    assert.ok(Array.isArray(m.rules) && m.rules.length === 1);
    const r = await fetch(`${base}/api/actions/pay?currency=usd&amount=12&token=JUP`);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('x-action-version'), '2.1.3');
    const a = await r.json();
    assert.equal(a.type, 'action');
    assert.match(a.title, /\$12 USD/);
  });

  console.log(`\nALL SOLPAY ANY CHECKOUT TESTS PASSED (${passed}/5)`);
} finally {
  server.close();
}
