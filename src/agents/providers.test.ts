import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { OpenAIAgent } from './openai';
import { AnthropicAgent } from './anthropic';
import { Hand } from '../engine/game';
import { Tournament } from '../engine/tournament';
import { buildPlayerView } from './view';
import type { DecisionContext } from './types';

/**
 * Fake OpenAI + Anthropic endpoints: first reply requests an info tool,
 * second reply calls take_action. Verifies the tool loops end to end.
 */
let server: Server;
let base = '';
const seen: Array<{ path: string; headers: Record<string, string | string[] | undefined>; body: any }> = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const body = JSON.parse(raw || '{}');
      seen.push({ path: req.url!, headers: req.headers, body });
      res.setHeader('content-type', 'application/json');
      if (req.url!.includes('/chat/completions')) {
        const hasToolResult = body.messages.some((m: any) => m.role === 'tool');
        const message = hasToolResult
          ? { role: 'assistant', content: null, tool_calls: [{ id: 'c2', type: 'function', function: { name: 'take_action', arguments: JSON.stringify({ reasoning: 'Strong hand.', action: 'raise', amount: 300 }) } }] }
          : { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'get_opponent_stats', arguments: '{}' } }] };
        res.end(JSON.stringify({ id: 'x', object: 'chat.completion', created: 0, model: body.model, choices: [{ index: 0, finish_reason: 'tool_calls', message }], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } }));
      } else if (req.url!.includes('/v1/messages')) {
        const last = body.messages[body.messages.length - 1];
        const hasToolResult = Array.isArray(last.content) && last.content.some((b: any) => b.type === 'tool_result');
        const content = hasToolResult
          ? [{ type: 'thinking', thinking: '', signature: 'sig' }, { type: 'tool_use', id: 't2', name: 'take_action', input: { reasoning: 'Fold weak.', action: 'fold', amount: 0 } }]
          : [{ type: 'text', text: 'Let me check history.' }, { type: 'tool_use', id: 't1', name: 'get_hand_history', input: { last_n: 3 } }];
        res.end(JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: body.model, content, stop_reason: 'tool_use', stop_details: null, usage: { input_tokens: 20, output_tokens: 7 } }));
      } else {
        res.statusCode = 404;
        res.end('{}');
      }
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const addr = server.address() as { port: number };
  base = `http://127.0.0.1:${addr.port}`;
});
afterAll(() => server.close());

function ctx(): DecisionContext {
  const t = new Tournament({ players: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }], startingStack: 10000, handsPerLevel: 10, anteType: 'none', seed: 3 });
  const h: Hand = t.nextHand();
  const legal = h.legalActions();
  const view = buildPlayerView(t, h, h.toAct!, legal);
  return {
    view,
    legal,
    signal: new AbortController().signal,
    tools: { getGameState: () => view, getHandHistory: () => ['Hand #0: nothing'], getOpponentStats: () => ({}), getTournamentInfo: () => ({}) },
  };
}

describe('provider tool loops (mock server)', () => {
  it('OpenAI: info tool then take_action', async () => {
    const agent = new OpenAIAgent({ id: 'o', name: 'O', provider: 'openai', model: 'gpt-test', apiKey: 'k', baseUrl: base + '/v1' });
    const d = await agent.decide(ctx());
    expect(d.action).toEqual({ type: 'raise', amount: 300 });
    expect(d.reasoning).toBe('Strong hand.');
    expect(d.toolCalls.map((t) => t.name)).toEqual(['get_opponent_stats', 'take_action']);
    expect(d.usage).toEqual({ inputTokens: 20, outputTokens: 10 });
    const req = seen.find((s) => s.path.includes('chat'))!;
    expect(req.body.tools.map((t: any) => t.function.name)).toContain('take_action');
    expect(req.body.messages[0].role).toBe('system');
  });

  it('Anthropic: info tool then take_action, thinking blocks passed back', async () => {
    const agent = new AnthropicAgent({ id: 'c', name: 'C', provider: 'anthropic', model: 'claude-opus-5-5', apiKey: 'k', baseUrl: base });
    const d = await agent.decide(ctx());
    expect(d.action).toEqual({ type: 'fold' });
    expect(d.toolCalls.map((t) => t.name)).toEqual(['get_hand_history', 'take_action']);
    const reqs = seen.filter((s) => s.path.includes('/v1/messages'));
    expect(reqs).toHaveLength(2);
    expect(reqs[0].headers['anthropic-dangerous-direct-browser-access']).toBe('true');
    // Browser requests must carry the key as x-api-key (Bearer is rejected for CORS requests).
    expect(reqs[0].headers['x-api-key']).toBe('k');
    expect(reqs[0].headers['authorization']).toBeUndefined();
    expect(reqs[0].body.tool_choice).toEqual({ type: 'auto' });
    // Second request carries the assistant turn unchanged + one user message with the tool_result.
    const msgs = reqs[1].body.messages;
    expect(msgs[1].role).toBe('assistant');
    expect(msgs[2].content[0]).toMatchObject({ type: 'tool_result', tool_use_id: 't1' });
  });
});
