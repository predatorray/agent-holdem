import { Box, Typography } from '@mui/material';
import { useEffect, useState } from 'react';
import { PlayingCard } from './PlayingCard';
import { ChipStack } from './ChipStack';
import { FELT } from './theme';
import { positionsForHand } from '../agents/view';
import type { RunnerState, SeatInfo } from '../runner/TournamentRunner';
import type { SeatPlayer } from '../engine/types';

export const TABLE_W = 1180;
export const TABLE_H = 820;
const CX = TABLE_W / 2;
const CY = 390;
const SEAT_RX = 465;
const SEAT_RY = 305;

function seatPos(i: number, n: number) {
  // Seat 0 at bottom centre, clockwise.
  const a = Math.PI / 2 + (i * 2 * Math.PI) / n;
  return { x: CX + SEAT_RX * Math.cos(a), y: CY + SEAT_RY * Math.sin(a) };
}

export function Table({ state, showHoleCards }: { state: RunnerState; showHoleCards: boolean }) {
  const hand = state.hand;
  const n = state.seats.length;
  const positions = hand ? positionsForHand(hand) : [];
  const winners = new Set(hand?.complete ? hand.awards.flatMap((a) => a.winners) : []);
  const shown = new Map(hand?.showdown.map((s) => [s.playerId, s]) ?? []);
  const winningCards = new Set(hand?.showdown.filter((s) => winners.has(s.playerId)).flatMap((s) => s.bestCards) ?? []);
  const potDisplay = hand ? (hand.complete ? hand.awards.reduce((s, a) => s + a.amount, 0) : hand.potTotal) : 0;
  const collected = hand && !hand.complete ? hand.players.reduce((s, p) => s + p.committed - p.bet, 0) : 0;

  return (
    <Box sx={{ position: 'relative', width: TABLE_W, height: TABLE_H }}>
      {/* Table rim + felt */}
      <Box
        sx={{
          position: 'absolute',
          left: CX - 430,
          top: CY - 250,
          width: 860,
          height: 500,
          borderRadius: '250px',
          background: `linear-gradient(180deg, ${FELT.rimHighlight}, ${FELT.rim})`,
          boxShadow: '0 20px 50px rgba(0,0,0,.6), inset 0 2px 0 rgba(255,255,255,.08)',
        }}
      />
      <Box
        sx={{
          position: 'absolute',
          left: CX - 405,
          top: CY - 225,
          width: 810,
          height: 450,
          borderRadius: '225px',
          background: `radial-gradient(ellipse at center, ${FELT.felt} 0%, ${FELT.feltDark} 100%)`,
          boxShadow: 'inset 0 0 40px rgba(0,0,0,.5)',
          border: `2px solid ${FELT.line}`,
        }}
      />

      {/* Centre: pot + board */}
      <Box sx={{ position: 'absolute', left: CX, top: CY, transform: 'translate(-50%, -50%)', textAlign: 'center' }}>
        <Box sx={{ height: 34, display: 'flex', justifyContent: 'center', alignItems: 'center', mb: 1 }}>
          {potDisplay > 0 && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, bgcolor: 'rgba(0,0,0,.35)', px: 1.5, py: 0.25, borderRadius: 4 }}>
              {collected > 0 && <ChipStack amount={collected} size={18} label={false} />}
              <Typography sx={{ color: '#eceff1', fontSize: 17, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                {hand?.complete ? `Won ${potDisplay.toLocaleString()}` : `Pot ${(collected || potDisplay).toLocaleString()}`}
              </Typography>
              {!hand?.complete && collected > 0 && collected !== potDisplay && (
                <Typography sx={{ color: '#90a4ae', fontSize: 13, fontVariantNumeric: 'tabular-nums' }}>total {potDisplay.toLocaleString()}</Typography>
              )}
            </Box>
          )}
        </Box>
        <Box sx={{ display: 'flex', gap: 1, justifyContent: 'center', minHeight: 90 }}>
          {[0, 1, 2, 3, 4].map((i) =>
            hand?.board[i] ? (
              <PlayingCard key={hand.board[i]} card={hand.board[i]} size={64} highlight={winningCards.has(hand.board[i])} />
            ) : (
              <Box key={'e' + i} sx={{ width: 64, height: 90, borderRadius: '6px', border: `2px dashed ${FELT.line}` }} />
            ),
          )}
        </Box>
        <Box sx={{ height: 30, mt: 1 }}>
          {hand?.complete && hand.awards[0]?.handName && (
            <Typography sx={{ color: '#ffe082', fontWeight: 700, fontSize: 18, textShadow: '0 1px 2px #000' }}>
              {hand.awards[0].winners.map((id) => state.seats.find((s) => s.id === id)?.name).join(' & ')} — {hand.awards[0].handName}
            </Typography>
          )}
        </Box>
      </Box>

      {/* Seats */}
      {state.seats.map((seat) => {
        const pos = seatPos(seat.seat, n);
        const idx = hand ? hand.players.findIndex((p) => p.id === seat.id) : -1;
        const hp = idx >= 0 ? hand!.players[idx] : undefined;
        const isButton = !!hand && idx === hand.buttonIndex;
        // Bet chips & dealer button sit between seat and centre.
        const bx = pos.x + (CX - pos.x) * 0.42;
        const by = pos.y + (CY - pos.y) * 0.42;
        return (
          <Box key={seat.id}>
            {hp && hp.bet > 0 && !hand!.complete && (
              <Box sx={{ position: 'absolute', left: bx, top: by, transform: 'translate(-50%, -50%)' }}>
                <ChipStack amount={hp.bet} size={20} />
              </Box>
            )}
            <Seat
              seat={seat}
              player={hp}
              x={pos.x}
              y={pos.y}
              position={idx >= 0 ? positions[idx] : undefined}
              thinking={state.thinkingId === seat.id}
              lastAction={state.lastAction[seat.id]}
              revealed={showHoleCards || shown.has(seat.id)}
              winner={winners.has(seat.id)}
              winningCards={winningCards}
              handLabel={shown.get(seat.id)?.handName}
              isButton={isButton}
            />
          </Box>
        );
      })}
    </Box>
  );
}

interface SeatProps {
  seat: SeatInfo;
  player?: SeatPlayer;
  x: number;
  y: number;
  position?: string;
  thinking: boolean;
  lastAction?: { text: string; reasoning?: string };
  revealed: boolean;
  winner: boolean;
  winningCards: Set<string>;
  handLabel?: string;
  isButton: boolean;
}

function Seat({ seat, player, x, y, position, thinking, lastAction, revealed, winner, winningCards, handLabel, isButton }: SeatProps) {
  const out = seat.place !== undefined && !player;
  const folded = player?.folded;
  const color = seat.color ?? '#90a4ae';
  const stack = player ? player.stack : seat.stack;
  const elapsed = useElapsed(thinking);
  return (
    <Box sx={{ position: 'absolute', left: x, top: y, transform: 'translate(-50%, -50%)', width: 210, textAlign: 'center' }}>
      {/* Hole cards */}
      <Box sx={{ display: 'flex', justifyContent: 'center', gap: 0.5, height: 66, mb: -1.5, position: 'relative', zIndex: 0 }}>
        {player && player.hole.length > 0 &&
          player.hole.map((c, i) => (
            <PlayingCard key={i} card={revealed ? c : undefined} faceDown={!revealed} size={47} dim={folded} highlight={winner && winningCards.has(c)} />
          ))}
      </Box>
      {/* Name plate */}
      <Box
        sx={{
          position: 'relative',
          zIndex: 1,
          bgcolor: out ? 'rgba(30,30,30,.85)' : 'rgba(13,17,23,.92)',
          border: `2px solid ${winner ? '#ffca28' : thinking ? color : 'rgba(255,255,255,.15)'}`,
          borderRadius: 2,
          px: 1.25,
          py: 0.6,
          opacity: out ? 0.5 : folded ? 0.65 : 1,
          boxShadow: thinking ? `0 0 18px 3px ${color}` : winner ? '0 0 18px 3px #ffca28' : '0 4px 10px rgba(0,0,0,.5)',
          transition: 'box-shadow .3s, border-color .3s, opacity .3s',
          animation: thinking ? 'pulse 1.2s ease-in-out infinite' : 'none',
          '@keyframes pulse': { '50%': { boxShadow: `0 0 6px 1px ${color}` } },
        }}
      >
        {isButton && (
          <Box
            sx={{
              position: 'absolute', right: -13, top: -13, width: 26, height: 26, borderRadius: '50%', bgcolor: '#fafafa', color: '#111',
              fontWeight: 800, fontSize: 13, display: 'flex', alignItems: 'center', justifyContent: 'center',
              boxShadow: '0 2px 4px rgba(0,0,0,.6)', border: '2px solid #bdbdbd',
            }}
          >
            D
          </Box>
        )}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
          <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: color, flexShrink: 0 }} />
          <Typography noWrap sx={{ fontWeight: 700, fontSize: 16, flex: 1, textAlign: 'left' }}>
            {seat.name}
          </Typography>
          {position && (
            <Typography sx={{ fontSize: 11, fontWeight: 700, px: 0.6, borderRadius: 1, bgcolor: 'rgba(255,255,255,.12)', color: '#cfd8dc' }}>
              {position}
            </Typography>
          )}
        </Box>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <Typography noWrap sx={{ fontSize: 11.5, color: '#90a4ae', maxWidth: 135, textAlign: 'left' }} title={seat.providerLabel}>
            {seat.providerLabel}
            {seat.note ? ' · fallback' : ''}
          </Typography>
          <Typography sx={{ fontWeight: 700, fontSize: 15, color: out ? '#9e9e9e' : '#a5d6a7', fontVariantNumeric: 'tabular-nums' }}>
            {out ? `#${seat.place}` : player?.allIn && !folded ? 'ALL-IN' : stack.toLocaleString()}
          </Typography>
        </Box>
      </Box>
      {/* Action / reasoning bubble */}
      <Box sx={{ height: 40, mt: 0.5 }}>
        {thinking ? (
          <Typography sx={{ fontSize: 13, color, fontStyle: 'italic' }}>thinking… {elapsed}s</Typography>
        ) : handLabel ? (
          <Typography sx={{ fontSize: 13, color: winner ? '#ffe082' : '#cfd8dc', fontWeight: 600 }}>{handLabel}</Typography>
        ) : lastAction && player ? (
          <Box>
            <Typography sx={{ fontSize: 13.5, fontWeight: 700, color: '#eceff1', textTransform: 'uppercase', letterSpacing: 0.5 }}>{lastAction.text}</Typography>
            {lastAction.reasoning && (
              <Typography
                sx={{ fontSize: 11.5, color: '#b0bec5', lineHeight: 1.2, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}
                title={lastAction.reasoning}
              >
                “{lastAction.reasoning}”
              </Typography>
            )}
          </Box>
        ) : null}
      </Box>
    </Box>
  );
}

function useElapsed(active: boolean) {
  const [s, setS] = useState(0);
  useEffect(() => {
    if (!active) {
      setS(0);
      return;
    }
    const start = Date.now();
    const t = setInterval(() => setS(Math.floor((Date.now() - start) / 1000)), 250);
    return () => clearInterval(t);
  }, [active]);
  return s;
}
