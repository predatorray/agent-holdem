import { useCallback, useEffect, useRef, useState } from 'react';
import { SetupPage } from './SetupPage';
import { TablePage } from './TablePage';
import { ResultsDialog } from './ResultsDialog';
import { TournamentRunner, type RunnerState, type TournamentResult } from '../runner/TournamentRunner';
import { loadInitialConfig, saveConfig } from '../config/load';
import { stripSecrets, type TournamentConfig } from '../config/schema';

export function App() {
  const [initial] = useState(loadInitialConfig);
  const [config, setConfig] = useState<TournamentConfig>(initial.config);
  const [runner, setRunner] = useState<TournamentRunner | null>(null);
  const [state, setState] = useState<RunnerState | null>(null);
  const [result, setResult] = useState<TournamentResult | null>(null);
  const [showResults, setShowResults] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    // Don't persist configs injected by the recorder (they may contain CI secrets).
    if (initial.source !== 'injected') saveConfig(config);
  }, [config, initial.source]);

  const start = useCallback((cfg: TournamentConfig) => {
    const r = new TournamentRunner(cfg);
    setRunner(r);
    setResult(null);
    r.subscribe(setState);
    window.__AGENT_HOLDEM_TRANSCRIPT__ = () => r.transcript();
    window.__AGENT_HOLDEM_STATE__ = 'running';
    r.run()
      .then((res) => {
        if (!res) {
          window.__AGENT_HOLDEM_STATE__ = 'stopped';
          return;
        }
        setResult(res);
        window.__AGENT_HOLDEM_RESULT__ = { ...res, config: stripSecrets(cfg) };
        window.__AGENT_HOLDEM_STATE__ = 'finished';
        if (!cfg.record) setTimeout(() => setShowResults(true), 2500);
      })
      .catch((e) => {
        console.error(e);
        window.__AGENT_HOLDEM_STATE__ = 'error';
        window.__AGENT_HOLDEM_RESULT__ = { error: String((e as Error).message ?? e) };
      });
  }, []);

  useEffect(() => {
    if (config.autoStart && !started.current) {
      started.current = true;
      if (window.__AGENT_HOLDEM_WAIT_FOR_CLICK__) {
        // The recorder clicks the page first so the on-device model may be created/downloaded
        // (Chrome can require a user gesture for that).
        window.addEventListener('pointerdown', () => start(config), { once: true });
      } else start(config);
    }
    window.__AGENT_HOLDEM_STATE__ ??= 'idle';
  }, [config, start]);

  if (runner && state) {
    return (
      <>
        <TablePage
          runner={runner}
          state={state}
          config={runner.config}
          onBack={() => {
            runner.stop();
            setRunner(null);
            setState(null);
          }}
          onShowResults={() => setShowResults(true)}
        />
        <ResultsDialog result={result} open={showResults} onClose={() => setShowResults(false)} />
      </>
    );
  }
  return <SetupPage config={config} onChange={setConfig} onStart={() => start({ ...config, seed: config.seed })} />;
}
