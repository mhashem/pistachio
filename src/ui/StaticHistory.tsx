/**
 * @component StaticHistory
 * @description Renders a static history item based on its type.
 * Extracted from App.tsx <Static> renderer (lines 2423–2486).
 */
import React from 'react';
import { Box, Text } from 'ink';
import { Banner } from './Banner.js';
import { UserInputBadge } from './UserInputBadge.js';
import { AgentMessage } from './AgentMessage.js';
import { SessionTimer } from './SessionTimer.js';
import { BashBlock } from './BashBlock.js';
import { UpdateBlock } from './UpdateBlock.js';
import { ReadBlock } from './ReadBlock.js';
import { GenericToolBlock } from './GenericToolBlock.js';
import { getToolCategory } from './toolHelpers.js';
import { theme } from './theme.js';
import type { StaticItem } from './state/types.js';
import type { ToolStatusEntry } from './helpers.js';

/** Routes a completed tool status entry to its specialized block component. */
const renderToolBlock = (entry: ToolStatusEntry, key: string): React.ReactElement => {
  switch (getToolCategory(entry.name)) {
    case 'bash':
      return <BashBlock key={key} toolStatus={entry} />;
    case 'edit':
      return <UpdateBlock key={key} toolStatus={entry} />;
    case 'read':
      return <ReadBlock key={key} toolStatus={entry} />;
    default:
      return <GenericToolBlock key={key} toolStatus={entry} />;
  }
};

interface StaticHistoryItemProps {
  item: StaticItem;
}

export const StaticHistoryItem: React.FC<StaticHistoryItemProps> = ({ item }) => {
  if (item.type === 'banner')
    return (
      <Banner
        key={item.id}
        providerName={item.providerName!}
        envVarCount={item.envVarCount!}
      />
    );
  if (item.type === 'loaded')
    return (
      <Box key={item.id} flexDirection="column">
        {item.files!.map((f, i) => (
          <Text key={i} dimColor>
            {' '}
            ↳ loaded: <Text>{f}</Text>
          </Text>
        ))}
      </Box>
    );
  if (item.type === 'user') return <Text key={item.id}>{item.content}</Text>;
  if (item.type === 'user-badge')
    return <UserInputBadge key={item.id} text={item.text!} />;
  if (item.type === 'assistant')
    return (
      <Box borderStyle="single" borderColor={theme.colors.dotAgent} paddingX={2} marginY={1} width="100%">
        <AgentMessage key={item.id}>
          <Text>{item.content}</Text>
        </AgentMessage>
      </Box>
    );
  if (item.type === 'timing')
    return (
      <SessionTimer
        key={item.id}
        elapsedMs={item.elapsedMs ?? parseFloat(item.elapsed ?? '0') * 1000}
        cost={item.cost}
      />
    );
  if (item.type === 'thought') {
    const firstLine =
      item.elapsed ??
      (item.content || '').split('\n').find((l) => l.trim())?.slice(0, 60) ??
      '…';
    return (
      <Box key={item.id}>
        <Text dimColor>{`  ${theme.icons.thinking} thinking ▸ ${firstLine}`}</Text>
      </Box>
    );
  }
  if (item.type === 'tool' && item.toolStatus) {
    return renderToolBlock(item.toolStatus, item.id);
  }
  if (item.type === 'system') {
    return (
      <Box key={item.id} marginY={1}>
        <Text dimColor>{item.content ?? item.text}</Text>
      </Box>
    );
  }
  return null;
};
