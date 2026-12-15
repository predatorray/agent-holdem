import { Box, Typography } from '@mui/material';
import { useEffect, useRef } from 'react';
import type { LogEntry, RunnerState } from '../runner/TournamentRunner';

export function Leaderboard({ state }: { state: RunnerState }) {
  const total = state.seats.reduce((s, p) => s + p.stack, 0) || 1;
  const rows = state.seats.slice().sort((a, b) => {
    if (a.place !== undefined && b.place !== undefined) return a.place - b.place;
    if (a.place !== undefined && state.finished) return a.place - (b.place ?? 99);
    if (a.place !== undefined) return 1;
    if (b.place !== undefined) return -1;
    return b.stack - a.stack;
  });
  const live = (id: string) => state.hand?.players.find((p) => p.id === id);
  return (
    <Box>
      <Typography sx={{ fontSize: 13, fontWeight: 700, color: '#90a4ae', letterSpacing: 1, mb: 0.75 }}>LEADERBOARD</Typography>
      {rows.map((s, i) => {
        const hp = live(s.id);
        const chips = hp && !state.hand?.complete ? hp.stack + hp.committed : s.stack;
        const st = state.stats[s.id];
        const out = s.place !== undefined && s.stack === 0;
        return (
          <Box key={s.id} sx={{ mb: 0.75, opacity: out ? 0.5 : 1 }}>
            <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1 }}>
              <Typography sx={{ width: 22, color: '#90a4ae', fontSize: 14, fontWeight: 700 }}>{s.place ?? i + 1}</Typography>
              <Box sx={{ width: 9, height: 9, borderRadius: '50%', bgcolor: s.color, flexShrink: 0 }} />
              <Typography noWrap sx={{ flex: 1, fontWeight: 600, fontSize: 14.5 }}>
                {s.name}
                <Typography component="span" sx={{ color: '#78909c', fontSize: 12 }}> · {s.providerLabel}</Typography>
              </Typography>
              <Typography sx={{ fontWeight: 700, fontSize: 14.5, fontVariantNumeric: 'tabular-nums' }}>{out ? 'out' : chips.toLocaleString()}</Typography>
            </Box>
            <Box sx={{ ml: '30px', height: 4, bgcolor: 'rgba(255,255,255,.08)', borderRadius: 2, overflow: 'hidden' }}>
              <Box sx={{ width: `${(chips / total) * 100}%`, height: '100%', bgcolor: s.color, transition: 'width .5s' }} />
            </Box>
            {st && st.decisions > 0 && (
              <Typography sx={{ ml: '30px', fontSize: 11, color: '#78909c' }}>
                VPIP {pct(st.vpipHands, st.handsDealt)} · PFR {pct(st.pfrHands, st.handsDealt)} · won {st.handsWon} · {(st.totalLatencyMs / st.decisions / 1000).toFixed(1)}s/act
                {st.errors ? ` · ${st.errors} err` : ''}
              </Typography>
            )}
          </Box>
        );
      })}
    </Box>
  );
}

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '–');

const KIND_COLOR: Record<LogEntry['kind'], string> = {
  info: '#78909c',
  action: '#eceff1',
  street: '#81c784',
  win: '#ffd54f',
  error: '#ef9a9a',
  elim: '#ff8a65',
};

export function ActionLog({ state, maxItems = 60 }: { state: RunnerState; maxItems?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const items = state.log.slice(-maxItems);
  useEffect(() => {
    ref.current?.scrollTo({ top: ref.current.scrollHeight, behavior: 'smooth' });
  }, [state.log.length]);
  const colorOf = (id?: string) => state.seats.find((s) => s.id === id)?.color;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 }}>
      <Typography sx={{ fontSize: 13, fontWeight: 700, color: '#90a4ae', letterSpacing: 1, mb: 0.75 }}>ACTION LOG</Typography>
      <Box ref={ref} sx={{ overflowY: 'auto', flex: 1, pr: 0.5, scrollbarWidth: 'thin' }}>
        {items.map((e) => (
          <Box key={e.id} sx={{ mb: 0.4, borderLeft: e.playerId ? `3px solid ${colorOf(e.playerId)}` : '3px solid transparent', pl: 0.75 }}>
            <Typography sx={{ fontSize: 13, color: KIND_COLOR[e.kind], fontWeight: e.kind === 'street' || e.kind === 'win' ? 700 : 400 }}>{e.text}</Typography>
            {e.reasoning && <Typography sx={{ fontSize: 11.5, color: '#90a4ae', fontStyle: 'italic' }}>{e.reasoning}</Typography>}
          </Box>
        ))}
      </Box>
    </Box>
  );
}
