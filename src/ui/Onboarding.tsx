/**
 * @component Onboarding
 * @part Branding & Onboarding
 * @description A guided first-run experience that helps users configure their preferred AI provider and API keys.
 */
import React, { useState } from 'react';
import { Box, Text, useInput } from 'ink';
import chalk from 'chalk';
import figures from 'figures';
import { config } from '../core/config.js';

const PROVIDERS = [
  { name: 'Gemini  (Google AI)', value: 'gemini' },
  { name: 'OpenAI  (GPT-4o)', value: 'openai' },
  { name: 'Claude  (Anthropic)', value: 'claude' },
  { name: 'Ollama  (Local)', value: 'ollama' },
  { name: 'Mock    (no key — for testing)', value: 'mock' },
] as const;

const ENV_KEY_MAP: Record<string, string> = {
  gemini: 'GEMINI_API_KEY',
  openai: 'OPENAI_API_KEY',
  claude: 'ANTHROPIC_API_KEY',
};

interface OnboardingProps {
  onComplete: () => void;
}

type Step = 'provider' | 'apiKey' | 'done';

export const Onboarding: React.FC<OnboardingProps> = ({ onComplete }) => {
  const [step, setStep] = useState<Step>('provider');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [chosenProvider, setChosenProvider] = useState('');
  const [apiKeyInput, setApiKeyInput] = useState('');

  useInput((input, key) => {
    if (step === 'provider') {
      if (key.upArrow) {
        setSelectedIdx((prev) => (prev - 1 + PROVIDERS.length) % PROVIDERS.length);
      } else if (key.downArrow) {
        setSelectedIdx((prev) => (prev + 1) % PROVIDERS.length);
      } else if (key.return) {
        const provider = PROVIDERS[selectedIdx].value;
        config.set('provider', provider);
        setChosenProvider(provider);
        if (provider === 'mock' || provider === 'ollama') {
          setStep('done');
          setTimeout(onComplete, 500);
        } else {
          setStep('apiKey');
        }
      }
      return;
    }

    if (step === 'apiKey') {
      if (key.return) {
        if (apiKeyInput.trim()) {
          config.set('apiKey', apiKeyInput.trim());
          setStep('done');
          setTimeout(onComplete, 500);
        }
      } else if (key.backspace || key.delete || input === '\u007f' || input === '\b') {
        setApiKeyInput((prev) => prev.slice(0, -1));
      } else if (input && !key.ctrl && !key.meta && input !== '\r' && input !== '\n') {
        setApiKeyInput((prev) => prev + input);
      }
      return;
    }
  });

  return (
    <Box flexDirection="column">
      <Text bold>{'\n  Welcome to Pistachio!\n'}</Text>
      <Text dimColor>{"  Let's get you set up before we start.\n"}</Text>

      {step === 'provider' && (
        <Box flexDirection="column">
          <Text> Choose your LLM provider:</Text>
          <Text>{''}</Text>
          {PROVIDERS.map((p, i) => (
            <Text key={p.value}>
              {'  '}
              {i === selectedIdx ? chalk.green.bold('❯') : ' '}{' '}
              {i === selectedIdx ? chalk.green.bold(p.name) : p.name}
            </Text>
          ))}
        </Box>
      )}

      {step === 'apiKey' && (
        <Box flexDirection="column">
          <Text>
            {' '}
            Enter your {chosenProvider} API key (or set ${ENV_KEY_MAP[chosenProvider]}):
          </Text>
          <Text>{''}</Text>
          <Text>
            {' '}
            {'•'.repeat(apiKeyInput.length)}
            <Text dimColor>{'█'}</Text>
          </Text>
        </Box>
      )}

      {step === 'done' && (
        <Text color="green">{`\n  ${figures.tick} Configuration saved. Starting session...\n`}</Text>
      )}
    </Box>
  );
};

/**
 * Returns true when the active provider requires an API key and none is
 * found in config or the environment.
 */
export const needsOnboarding = (): boolean => {
  const provider = String(config.get('provider'));
  if (provider === 'mock' || provider === 'ollama') return false;
  if (config.get('apiKey')) return false;
  const envKey = ENV_KEY_MAP[provider];
  return !(envKey && process.env[envKey]);
};
