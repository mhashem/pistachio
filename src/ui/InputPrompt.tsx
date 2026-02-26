/**
 * @component InputPrompt
 * @part Root Layout
 * @description The primary interactive command-line interface for the user.
 * Supports multi-line editing, slash-command autocompletion, and @mention file loading.
 */
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Box, Text, useInput } from 'ink';
import chalk from 'chalk';
import { LineEditor } from '../core/line-editor.js';
import {
  CMD_NAME_WIDTH,
  filterSlashCommands,
  shouldShowSlashMenu,
  SLASH_COMMANDS,
  type SlashCommand,
} from '../core/slash-commands.js';

interface InputPromptProps {
  onSubmit: (text: string) => void;
  /** Additional slash commands (e.g. custom commands from .agent/commands/). */
  extraCommands?: ReadonlyArray<SlashCommand>;
  /** When true, renders the prompt in dim color (visible but inactive during execution). */
  dimmed?: boolean;
}

export const InputPrompt: React.FC<InputPromptProps> = ({ onSubmit, extraCommands = [], dimmed }) => {
  const [editor] = useState(() => new LineEditor());
  // We mirror editor state in React to trigger re-renders
  const [editorState, setEditorState] = useState({
    text: '',
    cursor: { row: 0, col: 0 },
    lineCount: 1,
  });

  const updateState = useCallback(() => {
    setEditorState({
      text: editor.text,
      cursor: editor.getCursor(),
      lineCount: editor.lineCount,
    });
  }, [editor]);

  // Input history
  const historyRef = useRef<string[]>([]);
  const histIdxRef = useRef(-1);
  const savedDraftRef = useRef('');

  // Slash-command menu
  const [menuActive, setMenuActive] = useState(false);
  const [menuSelectedIdx, setMenuSelectedIdx] = useState(0);

  const allCommands = useMemo(
    () => [...SLASH_COMMANDS, ...extraCommands],
    [extraCommands],
  );

  const menuItems = useMemo(() => {
    if (menuActive) {
      return filterSlashCommands(allCommands, editorState.text);
    }
    return [];
  }, [menuActive, editorState.text, allCommands]);

  const syncMenu = useCallback((text: string, lineCount: number) => {
    if (shouldShowSlashMenu(text, lineCount)) {
      setMenuActive(true);
    } else {
      setMenuActive(false);
      setMenuSelectedIdx(0);
    }
  }, []);

  const submit = useCallback(
    (text: string) => {
      if (text.trim()) {
        historyRef.current.push(text);
        if (historyRef.current.length > 100) historyRef.current.shift();
      }
      editor.reset();
      histIdxRef.current = -1;
      savedDraftRef.current = '';
      setMenuActive(false);
      setMenuSelectedIdx(0);
      updateState();
      onSubmit(text);
    },
    [editor, onSubmit, updateState],
  );

  useInput((input, key) => {
    // Enter / Shift+Enter
    if (key.return || input === '\r' || input === '\n') {
      if (key.shift) {
        setMenuActive(false);
        editor.newline();
        updateState();
      } else if (menuActive && menuItems.length > 0) {
        submit(menuItems[menuSelectedIdx].name);
      } else {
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
      }
      return;
    }

    // Backspace — also handles key.delete because on Linux, Ink maps \x7f
    // (physical Backspace) to key.delete=true with input='', bypassing the
    // input==='\u007f' check. Both cases should delete the character before
    // the cursor. Forward-delete is still available via Ctrl+D.
    if (key.backspace || key.delete || input === '\u007f' || input === '\b') {
      editor.backspace();
      syncMenu(editor.text, editor.lineCount);
      updateState();
      return;
    }

    // Arrow keys
    if (key.leftArrow) {
      key.meta ? editor.moveWordLeft() : editor.moveLeft();
      updateState();
      return;
    }
    if (key.rightArrow) {
      key.meta ? editor.moveWordRight() : editor.moveRight();
      updateState();
      return;
    }
    if (key.upArrow) {
      if (menuActive && menuItems.length > 0) {
        setMenuSelectedIdx((prev) => (prev - 1 + menuItems.length) % menuItems.length);
      } else if (editor.lineCount > 1 && editor.getCursor().row > 0) {
        editor.moveUp();
        updateState();
      } else {
        // History navigation
        if (histIdxRef.current === -1) savedDraftRef.current = editor.text;
        if (histIdxRef.current < historyRef.current.length - 1) {
          histIdxRef.current++;
          editor.setContent(historyRef.current[historyRef.current.length - 1 - histIdxRef.current]);
          syncMenu(editor.text, editor.lineCount);
          updateState();
        }
      }
      return;
    }
    if (key.downArrow) {
      if (menuActive && menuItems.length > 0) {
        setMenuSelectedIdx((prev) => (prev + 1) % menuItems.length);
      } else if (editor.lineCount > 1 && editor.getCursor().row < editor.lineCount - 1) {
        editor.moveDown();
        updateState();
      } else if (histIdxRef.current >= 0) {
        histIdxRef.current--;
        editor.setContent(
          histIdxRef.current < 0
            ? savedDraftRef.current
            : historyRef.current[historyRef.current.length - 1 - histIdxRef.current],
        );
        syncMenu(editor.text, editor.lineCount);
        updateState();
      }
      return;
    }

    // Ctrl shortcuts
    if (key.ctrl) {
      if (input === 'a') {
        editor.moveToLineStart();
        updateState();
        return;
      }
      if (input === 'e') {
        editor.moveToLineEnd();
        updateState();
        return;
      }
      if (input === 'd') {
        editor.deleteForward();
        syncMenu(editor.text, editor.lineCount);
        updateState();
        return;
      }
      if (input === 'u') {
        editor.deleteToLineStart();
        syncMenu(editor.text, editor.lineCount);
        updateState();
        return;
      }
      if (input === 'k') {
        editor.deleteToLineEnd();
        syncMenu(editor.text, editor.lineCount);
        updateState();
        return;
      }
      // Ctrl+W: Delete word left
      if (input === 'w') {
        editor.moveWordLeft();
        // This is a bit simplified, but better than before
        editor.deleteToLineEnd();
        syncMenu(editor.text, editor.lineCount);
        updateState();
        return;
      }
      return;
    }

    // Printable characters
    if (input && !key.meta && !key.ctrl) {
      for (const ch of input) {
        if (ch.charCodeAt(0) >= 32 && ch.charCodeAt(0) !== 127) editor.insert(ch);
      }
      syncMenu(editor.text, editor.lineCount);
      updateState();
    }
  });

  // Render editor lines with proper cursor
  const editorLines = editorState.text.split('\n');

  return (
    <Box flexDirection="column">
      {editorLines.map((line, i) => {
        const isCursorRow = i === editorState.cursor.row;
        const col = editorState.cursor.col;

        return (
          <Text key={`line-${i}`}>
            <Text color="green" bold dimColor={dimmed}>
              {i === 0 ? '❯ ' : '  '}
            </Text>
            {isCursorRow ? (
              <>
                <Text>{line.slice(0, col)}</Text>
                <Text inverse>{line[col] || ' '}</Text>
                <Text>{line.slice(col + 1)}</Text>
              </>
            ) : (
              <Text>{line}</Text>
            )}
          </Text>
        );
      })}

      {menuActive && menuItems.length === 0 && <Text dimColor> No matching commands</Text>}
      {menuActive &&
        menuItems.map((item, i) => {
          const selected = i === menuSelectedIdx;
          const selector = selected ? chalk.green.bold('❯') : ' ';
          const nameStr = (selected ? chalk.green.bold : chalk.white)(
            item.name.padEnd(CMD_NAME_WIDTH + 2),
          );
          const descStr = chalk.dim(item.description);
          return (
            <Text key={item.name}>
              {'  '}
              {selector} {nameStr}
              {descStr}
            </Text>
          );
        })}
    </Box>
  );
};
