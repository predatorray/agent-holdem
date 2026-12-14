import type { Pot } from './types';

export interface Contribution {
  id: string;
  committed: number;
  folded: boolean;
}

/**
 * Build main pot + side pots from per-player total contributions.
 * Folded players' chips are dead money that goes into the pots they reached.
 * Adjacent pots with the same eligible set are merged.
 */
export function buildPots(contribs: Contribution[]): Pot[] {
  const live = contribs.filter((c) => !c.folded && c.committed > 0);
  const levels = [...new Set(live.map((c) => c.committed))].sort((a, b) => a - b);
  const pots: Pot[] = [];
  let prev = 0;
  for (const level of levels) {
    let amount = 0;
    for (const c of contribs) amount += Math.max(0, Math.min(c.committed, level) - prev);
    const eligible = live.filter((c) => c.committed >= level).map((c) => c.id);
    if (amount > 0) {
      const last = pots[pots.length - 1];
      if (last && sameSet(last.eligible, eligible)) last.amount += amount;
      else pots.push({ amount, eligible });
    }
    prev = level;
  }
  // Dead money above the highest live level (should be rare): add to the last pot.
  const top = prev;
  let leftover = 0;
  for (const c of contribs) leftover += Math.max(0, c.committed - top);
  if (leftover > 0) {
    if (pots.length) pots[pots.length - 1].amount += leftover;
    else pots.push({ amount: leftover, eligible: live.map((c) => c.id) });
  }
  return pots;
}

function sameSet(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((x) => b.includes(x));
}

/** Split `amount` among winners; odd chips go to winners in the given priority order. */
export function splitPot(amount: number, winnersInPriorityOrder: string[]): Record<string, number> {
  const n = winnersInPriorityOrder.length;
  const base = Math.floor(amount / n);
  let rem = amount - base * n;
  const shares: Record<string, number> = {};
  for (const id of winnersInPriorityOrder) {
    shares[id] = base + (rem > 0 ? 1 : 0);
    if (rem > 0) rem--;
  }
  return shares;
}
