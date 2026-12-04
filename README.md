# SolPay Any — Pay Any Merchant in Any Solana Token

> **Built from scratch during the Superteam × CoinGecko *Long Tail: Consumer Apps* Hackathon (Dec 2026).**  
> **Track:** Long Tail — Consumer Apps with CoinGecko Data  
> **Data Attribution:** Live FX & Solana Token Prices Powered by [CoinGecko API](https://www.coingecko.com/en/api)

**SolPay Any** makes crypto checkout simple enough for someone brand new to crypto:
- **Merchants** price items in their own local currency (**KRW, USD, EUR, JPY, GBP, CAD, AUD, SGD, PHP**) and receive predictable **USDC** settlement.
- **Shoppers** pay with whatever Solana token they already hold (**SOL, USDC, JUP, BONK, WIF, PYTH, RAY, ORCA**, or any custom Solana mint).
- Behind the clean two-card checkout UI, SolPay Any fetches live multi-currency FX rates from **CoinGecko**, verifies Solana DEX liquidity depth so shoppers never suffer hidden slippage, checks live **Jupiter** conversion routes, and renders an ISO-standard **Solana Pay QR code** (`solana:...`) plus a **Solana Blink** (`/api/actions/pay`).

---

## Live Screenshots

| 1. KRW (₩15,000) Local Currency -> JUP Solana Pay QR | 2. EUR (€19.50) Bakery Checkout -> Native SOL |
|---|---|
| ![KRW Checkout](docs/screenshots/01_krw_jup_checkout.png) | ![EUR Checkout](docs/screenshots/02_eur_sol_checkout.png) |

---

## How CoinGecko API Is Used

Dual-tier CoinGecko client (`src/checkout.js`) with request pacing, TTL caching, and automatic `429` backoff (works zero-key out of the box and upgrades automatically when `COINGECKO_PRO_API_KEY` is provided):

| Endpoint | Purpose |
|---|---|
| `/simple/price?ids=...&vs_currencies=usd,krw,eur,jpy,gbp,cad,aud,sgd,php` | Converts merchant prices from 9 local fiat currencies to USDC settlement and calculates live token payment amounts in one lightweight call |
| `/onchain/networks/solana/tokens/{mint}` | Verifies total Solana DEX liquidity depth (`total_reserve_in_usd`) and resolves arbitrary custom Solana token prices to warn shoppers before paying with thin-liquidity tokens |

---

## How Solana Is Used

1. **ISO-Standard Solana Pay Transfer Request URI & Scannable QR (`solana:<merchant>?amount=...&spl-token=...`):** Works directly with Phantom, Solflare, and Backpack mobile wallets.
2. **Live Jupiter Conversion Quoting (`lite-api.jup.ag/swap/v1/quote`):** Estimates exact swap slippage and routing DEXs to guarantee merchant USDC settlement.
3. **Solana Mainnet RPC Balance & Mint Inspection (`getBalance`, `getTokenAccountsByOwner`, `getAccountInfo`):** Connects Phantom/Solflare so shoppers immediately see which tokens in their wallet have enough balance to pay.
4. **Solana Actions / Blinks v2.1.3 (`/actions.json`, `GET /api/actions/pay`):** Shareable 1-click social checkout links.

---

## Quick Start

**Requirements:** Node.js `>= 20.0.0`

```bash
git clone https://github.com/OnTechnologyCo/solpay-any.git
cd solpay-any
npm install
cp .env.example .env   # Optional: add COINGECKO_PRO_API_KEY
npm start
```

Open **`http://127.0.0.1:3860`**, or share a pre-filled merchant checkout link like:
`http://127.0.0.1:3860/?item=Seoul+Coffee&amount=15000&currency=krw&token=JUP`

### Run Live End-to-End Tests

```bash
npm test
```

---

## License & Attribution

- MIT License — see [LICENSE](LICENSE).
- **Live FX & Solana Token Prices Powered by [CoinGecko API](https://www.coingecko.com/en/api).**
