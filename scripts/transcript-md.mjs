#!/usr/bin/env node
/**
 * Game transcript helpers, shared by scripts/record.mjs.
 *
 * CLI: regenerate transcript.md from a transcript.json written by the recorder:
 *   node scripts/transcript-md.mjs recordings/transcript.json > recordings/transcript.md
 */
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

/** Add video timestamps (seconds from the start of the recording) to a runner transcript. */
export function toVideoTranscript(tr, videoStartedAt) {
  const vt = (ms) => (typeof ms === 'number' ? Math.max(0, Math.round((ms - videoStartedAt) / 100) / 10) : undefined);
  return {
    ...tr,
    videoStartedAt,
    note: 'videoTime = seconds from the start of tournament.mp4 / tournament.webm (±0.5 s).',
    hands: tr.hands.map((h) => ({ ...h, videoStart: vt(h.startedAt), videoEnd: vt(h.endedAt) })),
    decisions: tr.decisions.map((d) => ({ ...d, videoThinkingStart: vt(d.startedAt), videoTime: vt(d.time) })),
    log: tr.log.map((e) => ({ ...e, videoTime: vt(e.time) })),
  };
}

const mmss = (t) => (t === undefined ? '--:--' : `${String(Math.floor(t / 60)).padStart(2, '0')}:${(t % 60).toFixed(1).padStart(4, '0')}`);

/** Human-readable Markdown for a video transcript (output of toVideoTranscript). */
export function renderTranscriptMd(out) {
  const L = [`# ${out.title ?? 'Tournament'} — transcript`, '', `Seed ${out.seed}. Times are positions in the video (mm:ss).`, '', '## Players', ''];
  for (const p of out.players) {
    L.push(
      `- **${p.name}**: ${p.provider}${p.model ? ` · ${p.model}` : ''}${p.effort ? ` · effort ${p.effort}` : ''}${p.persona ? ` · character ${p.persona}` : ''}` +
        ` → place ${p.place ?? '?'}, ${p.finalChips ?? '?'} chips`,
    );
  }
  for (const h of out.hands) {
    L.push('', `## Hand #${h.handNumber} (${mmss(h.videoStart)}–${mmss(h.videoEnd)}) · blinds ${h.smallBlind}/${h.bigBlind}${h.ante ? ` ante ${h.ante}` : ''} · button ${h.button}`, '');
    L.push(h.players.map((p) => `${p.name} [${p.position}] ${p.holeCards.join(' ')} (${p.startStack}→${p.endStack ?? '?'})`).join(' · '), '');
    for (const d of out.decisions.filter((x) => x.handNumber === h.handNumber)) {
      const extra = [d.correction && `corrected: ${d.correction}`, d.error && `ERROR: ${d.error}`, d.toolCalls.length > 1 && `tools: ${d.toolCalls.map((c) => c.name).join(', ')}`]
        .filter(Boolean)
        .join('; ');
      L.push(
        `- ${mmss(d.videoThinkingStart)}→${mmss(d.videoTime)} (${(d.latencyMs / 1000).toFixed(1)} s) **${d.player}** ` +
          `[${d.street}, ${d.holeCards.join(' ')}${d.board.length ? ` | ${d.board.join(' ')}` : ''}, pot ${d.pot}, to call ${d.toCall}]: **${d.action}**${extra ? ` _(${extra})_` : ''}`,
      );
      if (d.reasoning) L.push(`  > ${d.reasoning.replace(/\n+/g, ' ')}`);
    }
    for (const e of out.log.filter((x) => x.handNumber === h.handNumber && (x.kind === 'street' || x.kind === 'win' || x.kind === 'elim'))) {
      L.push(`- ${mmss(e.videoTime)} ${e.text}`);
    }
    // Always summarise the outcome from the hand record (complete even if the log missed events).
    const result = h.winners.map((w) => `${w.names.join(' & ')} ${w.names.length > 1 ? 'split' : 'win'} ${w.amount}${w.handName ? ` (${w.handName})` : ''}`).join('; ');
    L.push('', `**Result:** board ${h.board.length ? h.board.join(' ') : '(none)'} · ${result || 'no winner recorded'}` + (h.eliminated.length ? ` · eliminated: ${h.eliminated.map((e) => `${e.name} (#${e.place})`).join(', ')}` : ''));
  }
  return L.join('\n') + '\n';
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const file = process.argv[2];
  if (!file) {
    console.error('usage: node scripts/transcript-md.mjs path/to/transcript.json > transcript.md');
    process.exit(2);
  }
  process.stdout.write(renderTranscriptMd(JSON.parse(await readFile(file, 'utf8'))));
}
