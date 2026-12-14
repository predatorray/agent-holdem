export interface BlindLevel {
  level: number;
  smallBlind: number;
  bigBlind: number;
  ante: number;
}

export type AnteType = 'none' | 'classic' | 'bigBlind';

/**
 * A standard-ish tournament structure, expressed relative to a 100/200 start
 * and scaled to the starting stack. Antes start at level 4 (as in most live
 * tournaments). Default starting stack 10,000 → 50/100 first level (100 BB).
 */
const BASE: Array<[number, number, number]> = [
  [25, 50, 0],
  [50, 100, 0],
  [75, 150, 0],
  [100, 200, 25],
  [150, 300, 25],
  [200, 400, 50],
  [250, 500, 50],
  [300, 600, 75],
  [400, 800, 100],
  [500, 1000, 100],
  [600, 1200, 200],
  [800, 1600, 200],
  [1000, 2000, 300],
  [1500, 3000, 400],
  [2000, 4000, 500],
  [2500, 5000, 500],
  [3000, 6000, 1000],
  [4000, 8000, 1000],
  [5000, 10000, 1000],
  [6000, 12000, 2000],
  [8000, 16000, 2000],
  [10000, 20000, 3000],
  [15000, 30000, 4000],
  [20000, 40000, 5000],
];

/** Build a blind structure scaled so that level 1 big blind = startingStack / startingBigBlinds. */
export function defaultStructure(startingStack: number, startingBigBlinds = 100): BlindLevel[] {
  const factor = startingStack / startingBigBlinds / BASE[0][1];
  const round = (x: number) => {
    if (x <= 0) return 0;
    const mag = Math.pow(10, Math.max(0, Math.floor(Math.log10(x)) - 1));
    return Math.max(1, Math.round(x / mag) * mag);
  };
  return BASE.map(([sb, bb, ante], i) => {
    const B = round(bb * factor);
    return { level: i + 1, smallBlind: Math.max(1, round(sb * factor)), bigBlind: B, ante: round(ante * factor) };
  });
}

/** For BB-ante structures the ante paid by the big blind equals the big blind. */
export function levelFor(structure: BlindLevel[], handsPlayed: number, handsPerLevel: number): BlindLevel {
  const idx = Math.min(structure.length - 1, Math.floor(handsPlayed / Math.max(1, handsPerLevel)));
  return structure[idx];
}
