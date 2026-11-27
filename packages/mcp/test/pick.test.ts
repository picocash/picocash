import { describe, expect, it } from 'vitest';
import type { Proof } from '@picocash/sdk';
import { pickCovering } from '../src/wallet-service.js';
import { toUnits } from '../src/cli.js';

const proofs = (amounts: number[]) => amounts.map((amount, i) => ({ amount, secret: `s${i}`, C: 'c', id: 'k' }) as unknown as Proof);
const sum = (ps: Proof[]) => ps.reduce((a, p) => a + p.amount, 0);

describe('pickCovering', () => {
  it('uses an exact subset when one exists', () => {
    expect(pickCovering(proofs([8, 4, 2, 1, 1]), 6).map((p) => p.amount)).toEqual([4, 2]);
  });
  it('otherwise takes the largest proofs until the amount is covered, never the whole wallet', () => {
    const wallet = proofs([...Array(100).fill(1), 64, 64]);   // 228 in 102 proofs: more than the mint takes at once
    const picked = pickCovering(wallet, 100);
    expect(sum(picked)).toBeGreaterThanOrEqual(100);
    expect(picked.length).toBeLessThanOrEqual(64);
    expect(picked.length).toBeLessThan(wallet.length);
  });
  it('refuses a payment that would need more proofs than the mint accepts', () => {
    expect(() => pickCovering(proofs(Array(200).fill(1)), 100)).toThrow(/smaller parts/);
  });
});

describe('dollar amounts on the command line', () => {
  it('converts exactly, with no float rounding', () => {
    expect(toUnits('0.1')).toBe(100_000);
    expect(toUnits('10')).toBe(10_000_000);
    expect(toUnits('0.000001')).toBe(1);
  });
  it('refuses anything that is not a plain positive amount', () => {
    for (const bad of ['0', '-1', '1e3', '0.0000001', 'abc', '', '$5']) expect(() => toUnits(bad)).toThrow();
  });
});
