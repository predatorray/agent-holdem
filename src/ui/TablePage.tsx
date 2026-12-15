import { Box, Button, IconButton, Slider, Tooltip, Typography } from '@mui/material';
import PauseIcon from '@mui/icons-material/Pause';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import StopIcon from '@mui/icons-material/Stop';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import SpeedIcon from '@mui/icons-material/Speed';
import { useLayoutEffect, useRef, useState } from 'react';
import { Table, TABLE_H, TABLE_W } from './Table';
import { ActionLog, Leaderboard } from './Sidebar';
import type { RunnerState, TournamentRunner } from '../runner/TournamentRunner';
import type { TournamentConfig } from '../config/schema';

const CANVAS_W = 1600;
const CANVAS_H = 900;
const SIDEBAR_W = CANVAS_W - TABLE_W - 20;

interface Props {
  runner: TournamentRunner;
  state: RunnerState;
  config: TournamentConfig;
  onBack: () => void;
  onShowResults: () => void;
}

/** Fixed 1600×900 canvas scaled to fit the viewport — identical look on screen and in recordings. */
export function TablePage({ runner, state, config, onBack, onShowResults }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [speed, setSpeed] = useState(runner.speedMs);
  const record = !!config.record;

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      setScale(Math.min(el.clientWidth / CANVAS_W, el.clientHeight / CANVAS_H));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const lvl = state.level;
  const running = state.status === 'running';
  return (
    <Box ref={wrap} sx={{ position: 'fixed', inset: 0, bgcolor: '#0b0e13', overflow: 'hidden' }}>
      <Box
        sx={{
          position: 'absolute',
          left: '50%',
          top: '50%',
          width: CANVAS_W,
          height: CANVAS_H,
          transform: `translate(-50%, -50%) scale(${scale})`,
          transformOrigin: 'center',
          background: 'radial-gradient(ellipse at 40% 45%, #1b2430 0%, #0b0e13 70%)',
        }}
      >
        {/* Top bar */}
        <Box sx={{ height: 64, display: 'flex', alignItems: 'center', px: 3, gap: 2, borderBottom: '1px solid rgba(255,255,255,.06)' }}>
          {!record && (
            <Tooltip title="Back to setup">
              <IconButton onClick={onBack} size="small">
                <ArrowBackIcon />
              </IconButton>
            </Tooltip>
          )}
          <Typography sx={{ fontWeight: 800, fontSize: 22, letterSpacing: 0.5 }}>{config.title || "Agent Hold'em"}</Typography>
          <Box sx={{ flex: 1 }} />
          <Stat label="HAND" value={state.hand ? `#${state.hand.handNumber}` : '–'} />
          <Stat label={`LEVEL ${lvl.level}`} value={`${lvl.smallBlind.toLocaleString()}/${lvl.bigBlind.toLocaleString()}${state.hand?.ante ? ` (${state.hand.ante.toLocaleString()})` : ''}`} />
          <Stat label="NEXT LEVEL" value={`${state.handsUntilNextLevel} hands`} />
          <Stat label="PLAYERS" value={`${state.seats.filter((s) => s.stack > 0).length}/${state.seats.length}`} />
          {!record && (
            <>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, width: 170, ml: 1 }}>
                <SpeedIcon fontSize="small" sx={{ color: '#78909c' }} />
                <Slider
                  size="small"
                  min={0}
                  max={3000}
                  step={100}
                  value={3000 - speed}
                  onChange={(_, v) => {
                    const ms = 3000 - (v as number);
                    setSpeed(ms);
                    runner.speedMs = ms;
                  }}
                  aria-label="Speed"
                />
              </Box>
              {state.status === 'paused' ? (
                <IconButton onClick={() => runner.resume()} color="primary" aria-label="Resume">
                  <PlayArrowIcon />
                </IconButton>
              ) : (
                <IconButton onClick={() => runner.pause()} disabled={!running} aria-label="Pause">
                  <PauseIcon />
                </IconButton>
              )}
              <IconButton onClick={() => runner.stop()} disabled={state.finished || state.status === 'stopped'} aria-label="Stop">
                <StopIcon />
              </IconButton>
              {state.finished && (
                <Button variant="contained" onClick={onShowResults}>
                  Results
                </Button>
              )}
            </>
          )}
        </Box>

        <Box sx={{ display: 'flex', height: CANVAS_H - 64 }}>
          <Box sx={{ width: TABLE_W, height: TABLE_H, position: 'relative' }}>
            <Table state={state} showHoleCards={config.showHoleCards} />
            {(state.status === 'preparing' || state.status === 'error' || state.status === 'stopped' || state.status === 'paused') && (
              <Box sx={{ position: 'absolute', left: 0, right: 0, bottom: 16, textAlign: 'center' }}>
                <Typography sx={{ display: 'inline-block', bgcolor: 'rgba(0,0,0,.6)', px: 2, py: 0.75, borderRadius: 2, color: state.status === 'error' ? '#ef9a9a' : '#cfd8dc' }}>
                  {state.status === 'paused' ? 'Paused' : state.status === 'stopped' ? 'Stopped' : state.statusMessage ?? state.status}
                </Typography>
              </Box>
            )}
            {state.finished && <WinnerBanner state={state} />}
          </Box>
          <Box sx={{ width: SIDEBAR_W, display: 'flex', flexDirection: 'column', gap: 2, py: 2, pr: 2, minHeight: 0 }}>
            <Box sx={{ bgcolor: 'rgba(255,255,255,.03)', borderRadius: 2, p: 1.5 }}>
              <Leaderboard state={state} />
            </Box>
            <Box sx={{ bgcolor: 'rgba(255,255,255,.03)', borderRadius: 2, p: 1.5, flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
              <ActionLog state={state} />
            </Box>
          </Box>
        </Box>
      </Box>
    </Box>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Box sx={{ textAlign: 'right', minWidth: 80 }}>
      <Typography sx={{ fontSize: 10.5, color: '#78909c', fontWeight: 700, letterSpacing: 1 }}>{label}</Typography>
      <Typography sx={{ fontSize: 17, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{value}</Typography>
    </Box>
  );
}

function WinnerBanner({ state }: { state: RunnerState }) {
  const winner = state.seats.find((s) => s.place === 1);
  if (!winner) return null;
  // More than one player with chips → the game ended at the hand limit, not by elimination.
  const byLimit = state.seats.filter((s) => s.stack > 0).length > 1;
  return (
    <Box sx={{ position: 'absolute', left: '50%', top: 488, transform: 'translateX(-50%)', textAlign: 'center', bgcolor: 'rgba(0,0,0,.75)', border: '2px solid #ffca28', borderRadius: 3, px: 4, py: 1.5 }}>
      <Typography sx={{ color: '#ffca28', fontWeight: 800, fontSize: 28 }}>
        {byLimit ? `${winner.name} leads on chips` : `🏆 ${winner.name} wins!`}
      </Typography>
      <Typography sx={{ color: '#cfd8dc' }}>
        {winner.providerLabel} · {byLimit ? `hand limit reached after ${state.handsPlayed} hands` : `${state.handsPlayed} hands`}
      </Typography>
    </Box>
  );
}
