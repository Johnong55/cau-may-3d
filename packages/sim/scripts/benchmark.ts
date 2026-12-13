import { performance } from 'node:perf_hooks';
import {
  createGameConfig,
  runHeadlessBenchmark,
  type BotDifficulty,
  type MatchMode,
} from '../src/index.js';

function getFlag(args: readonly string[], name: string, fallback: string): string {
  const idx = args.indexOf(`--${name}`);
  const val = idx !== -1 ? args[idx + 1] : undefined;
  return val !== undefined ? val : fallback;
}

const args = process.argv.slice(2);
const matches = Number(getFlag(args, 'matches', '300'));
const mode = getFlag(args, 'mode', '1v1') as MatchMode;
const diffA = getFlag(args, 'diffA', 'pro') as BotDifficulty;
const diffB = getFlag(args, 'diffB', 'easy') as BotDifficulty;
const pointsToWin = Number(getFlag(args, 'points', '11'));
const bestOfSets = Number(getFlag(args, 'sets', '1'));
const runSuite = args.includes('--suite');

const config = createGameConfig({
  rules: {
    pointsToWin,
    pointCap: pointsToWin + 4,
    deuceThreshold: pointsToWin - 1,
    bestOfSets,
  },
});

const pairs: readonly [BotDifficulty, BotDifficulty][] = runSuite
  ? [
      ['medium', 'easy'],
      ['hard', 'medium'],
      ['pro', 'hard'],
      ['pro', 'easy'],
    ]
  : [[diffA, diffB]];

const perPairMatches = runSuite ? Math.max(1, Math.floor(matches / pairs.length)) : matches;

console.log(
  `[Cầu Mây 3D Benchmark] mode=${mode}, sets=${bestOfSets}, points=${pointsToWin}, matches/pair=${perPairMatches}`,
);

let grandTicks = 0;
const t0 = performance.now();

for (const [a, b] of pairs) {
  const start = performance.now();
  const report = runHeadlessBenchmark({
    matches: perPairMatches,
    mode,
    difficultyA: a,
    difficultyB: b,
    config,
  });
  const elapsedSec = Math.max(0.001, (performance.now() - start) / 1000);
  grandTicks += report.totalTicks;

  console.log(
    [
      `\n${a.toUpperCase()} (A) vs ${b.toUpperCase()} (B) — ${report.matches} matches in ${elapsedSec.toFixed(2)}s`,
      `  WinRate A: ${(report.winRateA * 100).toFixed(1)}% (${report.winsA}W / ${report.winsB}L / ${report.draws}D)`,
      `  Avg Score: ${report.avgPointsA.toFixed(1)} - ${report.avgPointsB.toFixed(1)}`,
      `  Avg Rally: ${report.avgRallyHits.toFixed(2)} hits | ${report.avgRallyDurationSec.toFixed(2)}s`,
      `  Spikes: ${report.spikesCount} | Faults/Rally: ${report.faultRatePerRally.toFixed(2)}`,
      `  Fault Breakdown: ${JSON.stringify(report.faultsByType)}`,
    ].join('\n'),
  );
}

const totalSec = Math.max(0.001, (performance.now() - t0) / 1000);
console.log(
  `\nTotal: ${pairs.length * perPairMatches} matches, ${grandTicks} ticks in ${totalSec.toFixed(2)}s (${Math.round(grandTicks / totalSec)} ticks/sec)`,
);
