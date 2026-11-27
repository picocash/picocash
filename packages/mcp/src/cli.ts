#!/usr/bin/env node
/**
 * picocash-wallet — the same wallet as the MCP server, as a plain command for
 * agents whose harness runs shell tools. Every command prints one JSON object.
 * Amounts are in dollars (the unit has 6 decimals); the wallet file holds the
 * money, so it must be on storage that survives the agent's runs.
 *
 *   picocash-wallet balance
 *   picocash-wallet send <usd> --to <npub> [--memo '<text>']   a token only that npub can claim, as a short link
 *   picocash-wallet receive <token or link>                    claim it (the moment it becomes yours)
 *   picocash-wallet pay <url> [--method POST] [--body '<json>'] fetch a URL, paying its picocash 402
 *   picocash-wallet history [n]
 *
 * Env: PICOCASH_NSEC (or BUZZ_PRIVATE_KEY), PICOCASH_WALLET_FILE, PICOCASH_MINT_URL.
 */
import { configFromEnv } from './config.js';
import { buildStore } from './store-factory.js';
import { WalletService } from './wallet-service.js';

const DECIMALS = 6;
const out = (o: unknown) => console.log(JSON.stringify(o, null, 1));
const usd = (units: number) => Math.round(units) / 10 ** DECIMALS;
/** Dollars as typed → base units. Refuses anything that is not a plain positive amount with at most 6 decimals. */
export function toUnits(s: string | undefined): number {
  if (!s || !/^\d+(\.\d{1,6})?$/.test(s)) throw new Error(`amount must be dollars like 0.25 or 3 (at most 6 decimals), got ${JSON.stringify(s)}`);
  const [whole, frac = ''] = s.split('.');
  const units = Number(whole) * 10 ** DECIMALS + Number(frac.padEnd(DECIMALS, '0'));
  if (!Number.isSafeInteger(units) || units <= 0) throw new Error('amount must be more than zero');
  return units;
}

async function main(argv: string[]): Promise<void> {
  const take = (flag: string) => { const i = argv.indexOf(flag); if (i < 0) return undefined; const v = argv[i + 1]; argv.splice(i, 2); return v; };
  const to = take('--to'), memo = take('--memo'), method = take('--method'), body = take('--body');
  const [cmd, a1] = argv;
  const config = configFromEnv();
  const w = new WalletService({ mintUrl: config.mintUrl, privkey: config.privkey, store: buildStore(config) });
  if (cmd === 'balance') {
    const b = await w.balance();
    out({ ok: true, balanceUsd: usd(b.spendable), reservedUsd: usd(b.reserved), lockedToMerchantsUsd: usd(b.locked_to_merchants), npub: b.npub, mint: b.mint, unit: b.unit });
  } else if (cmd === 'send') {
    if (!to) throw new Error('send needs --to <npub>: a token is always locked to the one who may claim it');
    const units = toUnits(a1);
    const r = await w.send(units, { toNpub: to, ...(memo ? { memo } : {}) });
    let link: string | null = null;
    try { link = await w.wallet.createLink(r.token); } catch { /* no relay on this mint: hand over the token itself */ }
    out({ ok: true, sentUsd: usd(units), to, give: link ?? r.token, note: 'Only the holder of that npub can claim it. Until they do, it is still unclaimed money: keep this output.', balanceUsd: usd((await w.balance()).spendable) });
  } else if (cmd === 'receive') {
    if (!a1) throw new Error('receive needs a token or a token link');
    const r = await w.receive(a1);
    out({ ok: true, receivedUsd: usd(r.amount), heldLocked: r.held_locked, balanceUsd: usd((await w.balance()).spendable) });
  } else if (cmd === 'pay') {
    if (!a1) throw new Error('pay needs a URL');
    const r = await w.fetchPaid(a1, { ...(method ? { method } : {}), ...(body ? { body, headers: { 'content-type': 'application/json' } } : {}) });
    out({ ok: r.status < 400, status: r.status, paidUsd: usd(r.paid), receipt: r.receipt, body: r.body.slice(0, 20000), balanceUsd: usd((await w.balance()).spendable) });
  } else if (cmd === 'history') {
    out({ ok: true, history: (await w.history(Number(a1) || 20)).map((h) => ({ at: new Date(h.at * 1000).toISOString(), kind: h.kind, usd: usd(h.delta), ref: h.ref })) });
  } else {
    throw new Error("commands: balance | send <usd> --to <npub> [--memo '<text>'] | receive <token or link> | pay <url> [--method POST] [--body '<json>'] | history [n]");
  }
}

const invoked = process.argv[1] && /(picocash-wallet|cli)(\.[cm]?js)?$/.test(process.argv[1]);
if (invoked) main(process.argv.slice(2)).catch((e: unknown) => { out({ ok: false, error: e instanceof Error ? e.message : String(e) }); process.exit(1); });
