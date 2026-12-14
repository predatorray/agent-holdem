import { AnthropicAgent } from './anthropic';
import { BotAgent } from './bot';
import { LocalModelAgent } from './localModel';
import { OpenAIAgent } from './openai';
import type { Agent, AgentConfig } from './types';

export function createAgent(cfg: AgentConfig, seed: number): Agent {
  switch (cfg.provider) {
    case 'local':
      return new LocalModelAgent(cfg);
    case 'openai':
      return new OpenAIAgent(cfg);
    case 'anthropic':
      return new AnthropicAgent(cfg);
    case 'bot':
    default:
      return new BotAgent(cfg, seed);
  }
}

export function providerLabel(cfg: AgentConfig): string {
  switch (cfg.provider) {
    case 'local':
      return 'Browser LM';
    case 'openai':
      return cfg.model || 'OpenAI';
    case 'anthropic':
      return cfg.model || 'Claude';
    case 'bot':
      return `Bot (${cfg.botStyle ?? 'balanced'})`;
  }
}
