import {
  Accordion, AccordionDetails, AccordionSummary, Alert, Box, Button, Container, FormControl, FormControlLabel, InputLabel, Link, MenuItem,
  Paper, Select, Snackbar, Stack, Switch, TextField, Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import CasinoIcon from '@mui/icons-material/Casino';
import { useEffect, useRef, useState } from 'react';
import { PlayerEditor } from './PlayerEditor';
import { newPlayer, normalizeConfig, stripSecrets, type TournamentConfig } from '../config/schema';
import { encodeConfig } from '../config/load';
import { localModelAvailability, type LocalAvailability } from '../agents/localAvailability';
import { BASE_SYSTEM_PROMPT, TOOL_INSTRUCTIONS, JSON_INSTRUCTIONS } from '../agents/prompts';
import { defaultStructure } from '../engine/blinds';
import type { AnteType } from '../engine/blinds';

interface Props {
  config: TournamentConfig;
  onChange: (c: TournamentConfig) => void;
  onStart: () => void;
}

const AVAIL_TEXT: Record<LocalAvailability, { sev: 'success' | 'info' | 'warning'; text: string }> = {
  available: { sev: 'success', text: 'Browser LanguageModel is available on this device.' },
  downloadable: { sev: 'info', text: 'Browser LanguageModel can be used; the on-device model will download on first start.' },
  downloading: { sev: 'info', text: 'Browser LanguageModel is downloading…' },
  unavailable: { sev: 'warning', text: 'Browser LanguageModel is unavailable on this device (hardware or settings). Players using it will fall back to the built-in bot.' },
  unsupported: { sev: 'warning', text: 'This browser has no LanguageModel (Prompt API). Use a recent desktop Chrome with built-in AI, or choose another provider. Players using it will fall back to the built-in bot.' },
};

export function SetupPage({ config, onChange, onStart }: Props) {
  const [avail, setAvail] = useState<LocalAvailability | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    localModelAvailability().then(setAvail);
  }, []);

  const set = (patch: Partial<TournamentConfig>) => onChange({ ...config, ...patch });
  const usesLocal = config.players.some((p) => p.provider === 'local');
  const missingKeys = config.players.filter((p) => (p.provider === 'openai' || p.provider === 'anthropic') && !p.apiKey && !p.baseUrl);
  const lvl1 = defaultStructure(config.startingStack, config.startingBigBlinds)[0];

  const copy = async (text: string, msg: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setToast(msg);
    } catch {
      setToast('Clipboard not available');
    }
  };

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(stripSecrets(config), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'agent-holdem-config.json';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importJson = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text());
      // Keep any keys the user already entered for the same provider.
      const next = normalizeConfig(parsed);
      next.players = next.players.map((p) => ({ ...p, apiKey: p.apiKey ?? config.players.find((q) => q.provider === p.provider && q.apiKey)?.apiKey }));
      onChange(next);
      setToast('Config imported');
    } catch (e) {
      setToast(`Import failed: ${(e as Error).message}`);
    }
  };

  const shareLink = () => {
    const url = new URL(window.location.href);
    url.search = '';
    url.searchParams.set('config', encodeConfig(config));
    return url.toString();
  };

  const recordPlayersJson = () =>
    JSON.stringify(
      stripSecrets(config).players.map(({ id: _id, color: _c, ...p }) => p),
    );

  return (
    <Container maxWidth="lg" sx={{ py: 4 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1 }}>
        <CasinoIcon color="primary" sx={{ fontSize: 36 }} />
        <Typography variant="h4" sx={{ fontWeight: 800 }}>
          Agent Hold'em
        </Typography>
      </Box>
      <Typography color="text.secondary" sx={{ mb: 3 }}>
        No-Limit Texas Hold'em tournaments played by AI agents. Benchmark models, or pit your own strategy prompt and API key against your friends'.
        Everything runs in your browser; API keys never leave it except to call the provider you chose.
      </Typography>

      {usesLocal && avail && avail !== 'available' && (
        <Alert severity={AVAIL_TEXT[avail].sev} sx={{ mb: 2 }}>
          {AVAIL_TEXT[avail].text}
        </Alert>
      )}
      {usesLocal && avail === 'available' && (
        <Alert severity="success" sx={{ mb: 2 }}>
          {AVAIL_TEXT.available.text}
        </Alert>
      )}
      {missingKeys.length > 0 && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          Missing API key for {missingKeys.map((p) => p.name).join(', ')}. Their decisions will fail and default to check/fold.
        </Alert>
      )}

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 340px' }, gap: 3 }}>
        <Box>
          <Typography variant="h6" sx={{ mb: 1 }}>
            Players ({config.players.length}/10)
          </Typography>
          <Stack spacing={1.5}>
            {config.players.map((p, i) => (
              <PlayerEditor
                key={p.id}
                player={p}
                index={i}
                canRemove={config.players.length > 2}
                onChange={(np) => set({ players: config.players.map((q) => (q.id === p.id ? np : q)) })}
                onRemove={() => set({ players: config.players.filter((q) => q.id !== p.id) })}
              />
            ))}
          </Stack>
          <Button
            startIcon={<AddIcon />}
            sx={{ mt: 1.5 }}
            disabled={config.players.length >= 10}
            onClick={() => set({ players: normalizeConfig({ ...config, players: [...config.players, newPlayer(config.players.length, 'local')] }).players })}
          >
            Add player
          </Button>

          <Accordion sx={{ mt: 3 }} disableGutters>
            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
              <Typography>Built-in system prompt (shared by all AI players)</Typography>
            </AccordionSummary>
            <AccordionDetails>
              <Typography component="pre" sx={{ whiteSpace: 'pre-wrap', fontSize: 13, color: 'text.secondary', m: 0 }}>
                {BASE_SYSTEM_PROMPT}
                {'\n\n— API agents (tool calling):\n'}
                {TOOL_INSTRUCTIONS}
                {'\n\n— Browser LanguageModel (structured JSON):\n'}
                {JSON_INSTRUCTIONS}
                {'\n\nEach player\'s strategy prompt is appended after this.'}
              </Typography>
            </AccordionDetails>
          </Accordion>
        </Box>

        <Box>
          <Paper variant="outlined" sx={{ p: 2, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <Typography variant="h6">Tournament</Typography>
            <TextField size="small" label="Title" value={config.title ?? ''} onChange={(e) => set({ title: e.target.value })} />
            <TextField
              size="small"
              type="number"
              label="Starting stack"
              value={config.startingStack}
              onChange={(e) => set({ startingStack: Number(e.target.value) })}
              helperText={`Level 1 blinds ${lvl1.smallBlind}/${lvl1.bigBlind}`}
            />
            <TextField
              size="small"
              type="number"
              label="Starting big blinds"
              value={config.startingBigBlinds}
              onChange={(e) => set({ startingBigBlinds: Number(e.target.value) })}
              helperText="100 = deep & slow · 20–30 = turbo, more all-ins"
            />
            <TextField size="small" type="number" label="Hands per blind level" value={config.handsPerLevel} onChange={(e) => set({ handsPerLevel: Number(e.target.value) })} />
            <FormControl size="small">
              <InputLabel>Antes</InputLabel>
              <Select label="Antes" value={config.anteType} onChange={(e) => set({ anteType: e.target.value as AnteType })}>
                <MenuItem value="bigBlind">Big-blind ante (from level 4)</MenuItem>
                <MenuItem value="classic">Classic ante, every player (from level 4)</MenuItem>
                <MenuItem value="none">No antes</MenuItem>
              </Select>
            </FormControl>
            <TextField size="small" type="number" label="Max hands (0 = play to the end)" value={config.maxHands} onChange={(e) => set({ maxHands: Number(e.target.value) })} />
            <Box sx={{ display: 'flex', gap: 1 }}>
              <TextField size="small" type="number" label="Seed" value={config.seed} onChange={(e) => set({ seed: Number(e.target.value) >>> 0 })} sx={{ flex: 1 }} />
              <Button size="small" onClick={() => set({ seed: Math.floor(Math.random() * 1e9) })}>
                Random
              </Button>
            </Box>
            <TextField size="small" type="number" label="Delay per action (ms)" value={config.actionDelayMs} onChange={(e) => set({ actionDelayMs: Number(e.target.value) })} />
            <TextField
              size="small"
              type="number"
              label="Default decision timeout (s)"
              value={config.decisionTimeoutMs / 1000}
              onChange={(e) => set({ decisionTimeoutMs: Number(e.target.value) * 1000 })}
            />
            <FormControlLabel control={<Switch checked={config.showHoleCards} onChange={(e) => set({ showHoleCards: e.target.checked })} />} label="Show all hole cards (spectator view)" />
            <FormControlLabel control={<Switch checked={config.fallbackToBot} onChange={(e) => set({ fallbackToBot: e.target.checked })} />} label="Replace agents that can't start with the bot" />
            <Button variant="contained" size="large" startIcon={<PlayArrowIcon />} onClick={onStart}>
              Start tournament
            </Button>
          </Paper>

          <Paper variant="outlined" sx={{ p: 2, mt: 2, display: 'flex', flexDirection: 'column', gap: 1 }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
              Share & record
            </Typography>
            <Button size="small" variant="outlined" onClick={exportJson}>
              Export config JSON (no keys)
            </Button>
            <Button size="small" variant="outlined" onClick={() => fileRef.current?.click()}>
              Import config JSON
            </Button>
            <input ref={fileRef} type="file" accept="application/json" hidden onChange={(e) => e.target.files?.[0] && importJson(e.target.files[0])} />
            <Button size="small" variant="outlined" onClick={() => copy(shareLink(), 'Share link copied (API keys are not included)')}>
              Copy share link
            </Button>
            <Button size="small" variant="outlined" onClick={() => copy(recordPlayersJson(), 'Players JSON copied — paste it into the "Record tournament" workflow')}>
              Copy players JSON for recording workflow
            </Button>
            <Typography variant="caption" color="text.secondary">
              Recording runs in GitHub Actions (<Link href="https://docs.github.com/actions/managing-workflow-runs/manually-running-a-workflow" target="_blank" rel="noreferrer">Run workflow → "Record tournament"</Link>). API keys there come from repository secrets.
            </Typography>
          </Paper>
        </Box>
      </Box>
      <Snackbar open={!!toast} autoHideDuration={3500} onClose={() => setToast(null)} message={toast} />
    </Container>
  );
}
