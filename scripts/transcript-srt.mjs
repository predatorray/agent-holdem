#!/usr/bin/env node
/**
 * Subtitles of what each agent was thinking, from a recorder transcript (transcript.json).
 * One cue per decision: it appears when the agent starts thinking ("thinking…" on screen)
 * and stays until the next agent starts thinking, showing the agent, its hole cards,
 * the action it took and its own reasoning, verbatim.
 *
 * CLI: node scripts/transcript-srt.mjs recordings/transcript.json > thoughts.srt
 */
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const SUIT = { s: '♠', h: '♥', d: '♦', c: '♣' };
const prettyCard = (c) => (c[0] === 'T' ? '10' : c[0]) + (SUIT[c[1]] ?? c[1]);

function srtTime(sec) {
  const ms = Math.max(0, Math.round(sec * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(ms % 1000, 3)}`;
}

/** Greedy word wrap. */
function wrap(text, width) {
  const lines = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (line && (line + ' ' + word).length > width) {
      lines.push(line);
      line = word;
    } else line = line ? line + ' ' + word : word;
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * @param {any} tr transcript.json content (video transcript, with videoThinkingStart / videoTime)
 * @param {{ width?: number, maxLines?: number, maxCue?: number, minCue?: number }} [opts]
 *   maxLines includes the header line; thoughts longer than the remaining lines are cut (rare: 3×56 chars).
 */
export function renderThoughtsSrt(tr, opts = {}) {
  const { width = 56, maxLines = 4, maxCue = 12, minCue = 2 } = opts;
  const ds = tr.decisions.filter((d) => typeof d.videoThinkingStart === 'number');
  const cues = [];
  ds.forEach((d, i) => {
    const start = d.videoThinkingStart;
    const next = ds[i + 1]?.videoThinkingStart ?? start + maxCue;
    let end = Math.min(next - 0.05, start + maxCue);
    if (end - start < minCue) end = Math.min(start + minCue, next - 0.05);
    const head = `${d.player} [${d.holeCards.map(prettyCard).join(' ')}] → ${d.action}`;
    const thought = (d.error ? `(error: ${d.error})` : d.reasoning ?? '').replace(/\s+/g, ' ').trim();
    const body = wrap(thought ? `“${thought}”` : '', width).slice(0, maxLines - 1);
    cues.push({ start, end, text: [head, ...body].join('\n') });
  });
  return cues.map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`).join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const file = process.argv[2];
  if (!file) {
    console.error('usage: node scripts/transcript-srt.mjs path/to/transcript.json > thoughts.srt');
    process.exit(2);
  }
  process.stdout.write(renderThoughtsSrt(JSON.parse(await readFile(file, 'utf8'))));
}
