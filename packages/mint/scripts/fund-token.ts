/**
 * fund-token — turn testnet pathUSD into picocash: quote → transferWithMemo → mint,
 * repeated in pieces no larger than the mint's per-quote limit. Prints ONE line per
 * piece: an unlocked token for `picocash-wallet receive` (pipe it straight into the
 * treasury wallet; an unlocked token is bearer money, so never log it).
 *
 *   tsx scripts/fund-token.ts <usd> [mint-url]      needs PICOCASH_E2E_PAYER_KEY (faucet-funded) in .env
 */
import { Wallet, serializeToken } from '@picocash/sdk';
import { createPublicClient, createWalletClient, defineChain, http, parseAbi } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

try { process.loadEnvFile(); } catch { /* env vars only */ }

const usd = Number(process.argv[2]); const mintUrl = (process.argv[3] ?? 'https://mint.picocash.dev').replace(/\/$/, '');
if (!(usd > 0)) throw new Error('usage: fund-token <usd> [mint-url]');
const payerKey = process.env.PICOCASH_E2E_PAYER_KEY as `0x${string}` | undefined;
if (!payerKey) throw new Error('PICOCASH_E2E_PAYER_KEY not set (see .env)');
const wallet = new Wallet({ mintUrl });
const info = await wallet.info(); const keyset = await wallet.getKeyset();
const max = Number(info.limits?.max_mint_amount ?? 5_000_000);
let left = Math.round(usd * 1e6);
const account = privateKeyToAccount(payerKey);
while (left > 0) {
  const amount = Math.min(left, max);
  const quote = await wallet.requestMintQuote(amount) as any;
  const chain = defineChain({ id: quote.deposit.chain_id, name: 'tempo', nativeCurrency: { name: 'USD', symbol: 'USD', decimals: 18 }, rpcUrls: { default: { http: [process.env.PICOCASH_TEMPO_RPC ?? 'https://rpc.moderato.tempo.xyz'] } } });
  const client = createWalletClient({ account, chain, transport: http() }); const pub = createPublicClient({ chain, transport: http() });
  const bal = await pub.readContract({ address: quote.deposit.token, abi: parseAbi(['function balanceOf(address) view returns (uint256)']), functionName: 'balanceOf', args: [account.address] });
  if (bal < BigInt(amount)) throw new Error(`payer holds ${Number(bal) / 1e6} of the backing token, needs ${amount / 1e6}: use the faucet first`);
  const hash = await client.writeContract({ address: quote.deposit.token, abi: parseAbi(['function transferWithMemo(address to, uint256 amount, bytes32 memo)']), functionName: 'transferWithMemo', args: [quote.deposit.to, BigInt(amount), quote.deposit.memo] });
  await pub.waitForTransactionReceipt({ hash });
  for (let i = 0; ; i++) { const q = await wallet.getMintQuote(quote.quote_id) as any; if (q.state === 'PAID') break; if (i > 90) throw new Error(`quote ${quote.quote_id} not seen paid after 3 minutes (tx ${hash})`); await new Promise((r) => setTimeout(r, 2000)); }
  const proofs = await wallet.mintProofs(quote.quote_id, amount);
  console.log(serializeToken({ mint: mintUrl, unit: keyset.unit, keyset_id: keyset.id, proofs }));
  console.error(`minted ${amount / 1e6} (tx ${hash})`);
  left -= amount;
}
