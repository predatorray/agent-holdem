import { Button, Dialog, DialogActions, DialogContent, DialogTitle, Table, TableBody, TableCell, TableHead, TableRow } from '@mui/material';
import type { TournamentResult } from '../runner/TournamentRunner';

export function ResultsDialog({ result, open, onClose }: { result: TournamentResult | null; open: boolean; onClose: () => void }) {
  if (!result) return null;
  const download = () => {
    const blob = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `agent-holdem-results-${result.seed}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '–');
  return (
    <Dialog open={open} onClose={onClose} maxWidth="lg" fullWidth>
      <DialogTitle>
        Results — {result.handsPlayed} hands (seed {result.seed})
      </DialogTitle>
      <DialogContent>
        <Table size="small">
          <TableHead>
            <TableRow>
              {['#', 'Player', 'Agent', 'Chips', 'Out at hand', 'Decisions', 'Avg time', 'Errors', 'Corrections', 'Tool calls', 'Tokens in/out', 'VPIP', 'PFR', 'Hands won'].map((h) => (
                <TableCell key={h}>{h}</TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {result.standings.map((s) => (
              <TableRow key={s.id}>
                <TableCell>{s.place}</TableCell>
                <TableCell>{s.name}</TableCell>
                <TableCell>
                  {s.provider}
                  {s.model ? ` · ${s.model}` : ''}
                </TableCell>
                <TableCell>{s.chips.toLocaleString()}</TableCell>
                <TableCell>{s.eliminatedAtHand ?? '–'}</TableCell>
                <TableCell>{s.stats.decisions}</TableCell>
                <TableCell>{s.stats.decisions ? `${(s.stats.totalLatencyMs / s.stats.decisions / 1000).toFixed(2)}s` : '–'}</TableCell>
                <TableCell>{s.stats.errors}</TableCell>
                <TableCell>{s.stats.corrections}</TableCell>
                <TableCell>{s.stats.toolCalls}</TableCell>
                <TableCell>
                  {s.stats.inputTokens.toLocaleString()} / {s.stats.outputTokens.toLocaleString()}
                </TableCell>
                <TableCell>{pct(s.stats.vpipHands, s.stats.handsDealt)}</TableCell>
                <TableCell>{pct(s.stats.pfrHands, s.stats.handsDealt)}</TableCell>
                <TableCell>{s.stats.handsWon}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </DialogContent>
      <DialogActions>
        <Button onClick={download}>Download JSON</Button>
        <Button onClick={onClose} variant="contained">
          Close
        </Button>
      </DialogActions>
    </Dialog>
  );
}
