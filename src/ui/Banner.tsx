import React from 'react';
import { Text } from 'ink';
import gradient from 'gradient-string';
import figlet from 'figlet';
import { VERSION } from './helpers.js';

const PISTACHIO_COLORS = ['#44aa44', '#cc3333', '#88cc88'];

export const Banner: React.FC = () => {
  const banner = figlet.textSync('PISTACHIO', { font: 'Slant', horizontalLayout: 'fitted' });
  const colored = gradient(PISTACHIO_COLORS).multiline(banner);

  return (
    <Text>
      {'\n' + colored + '\n'}
      <Text dimColor>  ℹ Pistachio v{VERSION} · Yet another AI Code Agent</Text>
      {'\n'}
    </Text>
  );
};
