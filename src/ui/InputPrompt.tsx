import React, { useRef, useState, useCallback } from 'react';
import { Box, Text, useInput } from 'ink';
import chalk from 'chalk';
import { LineEditor } from '../core/line-editor.js';
import {
  SLASH_COMMANDS,
  CMD_NAME_WIDTH,
  filterSlashCommands,
  shouldShowSlashMenu,
  type SlashCommand,
} from '../core/slash-commands.js';

interface InputPromptProps {
  onSubmit: (text: string) => void;
}

export const InputPrompt: React.FC<InputPromptProps> = ({ onSubmit }) => {
  const editorRef = useRef(new LineEditor());
  const [renderKey, setRenderKey] = useState(0);
  const rerender = useCallback(() => setRenderKey(k => k + 1), []);

  // Input history
  const historyRef = useRef<string[]>([]);
  const histIdxRef = useRef(-1);
  const savedDraftRef = useRef('');

  // Slash-command menu
  const [menuActive, setMenuActive] = useState(false);
  const [menuItems, setMenuItems] = useState<SlashCommand[]>([]);
  const [menuSelectedIdx, setMenuSelectedIdx] = useState(0);

  const editor = editorRef.current;

  const syncMenu = useCallback(() => {
    if (shouldShowSlashMenu(editor.text, editor.lineCount)) {
      setMenuActive(true);
      const items = filterSlashCommands(SLASH_COMMANDS, editor.text);
      setMenuItems(items);
      setMenuSelectedIdx(prev => Math.min(prev, Math.max(0, items.length - 1)));
    } else {
      setMenuActive(false);
      setMenuItems([]);
      setMenuSelectedIdx(0);
    }
  }, [editor]);

  const submit = useCallback((text: string) => {
    if (text.trim()) {
      historyRef.current.push(text);
      if (historyRef.current.length > 100) historyRef.current.shift();
    }
    editor.reset();
    histIdxRef.current = -1;
    savedDraftRef.current = '';
    setMenuActive(false);
    setMenuItems([]);
    setMenuSelectedIdx(0);
    rerender();
    onSubmit(text);
  }, [editor, onSubmit, rerender]);

  useInput((input, key) => {
    // Enter / Shift+Enter
    if (key.return) {
      if (key.shift) {
        setMenuActive(false);
        editor.newline();
        syncMenu();
        rerender();
      } else if (menuActive && menuItems.length > 0) {
        submit(menuItems[menuSelectedIdx].name);
      } else {
        setMenuActive(false);
        submit(editor.text);
      }
      return;
    }

    // Tab: select from menu
    if (key.tab) {
      if (menuActive && menuItems.length > 0) {
        submit(menuItems[menuSelectedIdx].name);
      }
      return;
    }

    // Escape: dismiss menu
    if (key.escape) {
      if (menuActive) {
        setMenuActive(false);
        rerender();
      }
      return;
    }

    // Backspace
    if (key.backspace || key.delete) {
      editor.backspace();
      syncMenu();
      rerender();
      return;
    }

    // Arrow keys
    if (key.leftArrow) {
      key.meta ? editor.moveWordLeft() : editor.moveLeft();
      rerender();
      return;
    }
    if (key.rightArrow) {
      key.meta ? editor.moveWordRight() : editor.moveRight();
      rerender();
      return;
    }
    if (key.upArrow) {
      if (menuActive && menuItems.length > 0) {
        setMenuSelectedIdx(prev => (prev - 1 + menuItems.length) % menuItems.length);
      } else if (editor.lineCount > 1) {
        editor.moveUp();
        rerender();
      } else {
        // History navigation
        if (histIdxRef.current === -1) savedDraftRef.current = editor.text;
        if (histIdxRef.current < historyRef.current.length - 1) {
          histIdxRef.current++;
          editor.setContent(historyRef.current[historyRef.current.length - 1 - histIdxRef.current]);
          syncMenu();
          rerender();
        }
      }
      return;
    }
    if (key.downArrow) {
      if (menuActive && menuItems.length > 0) {
        setMenuSelectedIdx(prev => (prev + 1) % menuItems.length);
      } else if (editor.lineCount > 1) {
        editor.moveDown();
        rerender();
      } else if (histIdxRef.current >= 0) {
        histIdxRef.current--;
        editor.setContent(
          histIdxRef.current < 0 ? savedDraftRef.current : historyRef.current[historyRef.current.length - 1 - histIdxRef.current],
        );
        syncMenu();
        rerender();
      }
      return;
    }

    // Ctrl shortcuts
    if (key.ctrl) {
      if (input === 'a') { editor.moveToLineStart(); rerender(); return; }
      if (input === 'e') { editor.moveToLineEnd(); rerender(); return; }
      if (input === 'u') { editor.deleteToLineStart(); syncMenu(); rerender(); return; }
      if (input === 'k') { editor.deleteToLineEnd(); syncMenu(); rerender(); return; }
      if (input === 'w') { editor.moveWordLeft(); editor.deleteToLineEnd(); syncMenu(); rerender(); return; }
      return;
    }

    // Printable characters
    if (input && !key.meta) {
      for (const ch of input) {
        if (ch.charCodeAt(0) >= 32) editor.insert(ch);
      }
      syncMenu();
      rerender();
    }
  });

  // Render editor lines
  const editorLines = editor.text.split('\n');
  const { row: cursorRow, col: cursorCol } = editor.getCursor();

  return (
    <Box flexDirection="column">
      {editorLines.map((line, i) => (
        <Text key={`${renderKey}-line-${i}`}>
          <Text color="green" bold>{i === 0 ? '❯ ' : '  '}</Text>
          <Text>{line}</Text>
          {i === cursorRow && <Text dimColor>{'█'}</Text>}
        </Text>
      ))}

      {menuActive && menuItems.length === 0 && (
        <Text dimColor>  No matching commands</Text>
      )}
      {menuActive && menuItems.map((item, i) => {
        const selected = i === menuSelectedIdx;
        const selector = selected ? chalk.green.bold('❯') : chalk.dim(' ');
        const nameStr = (selected ? chalk.green.bold : chalk.white)(
          item.name.padEnd(CMD_NAME_WIDTH + 2),
        );
        const descStr = chalk.dim(item.description);
        return (
          <Text key={item.name}>{'  '}{selector} {nameStr}{descStr}</Text>
        );
      })}
    </Box>
  );
};
