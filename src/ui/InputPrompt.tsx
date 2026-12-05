/**
 * @component InputPrompt
 * @part Root Layout
 * @description The primary interactive command-line interface for the user.
 * Supports multi-line editing, slash-command autocompletion, and @mention file loading.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Box, Text, useInput } from 'ink';
import chalk from 'chalk';
import { execSync } from 'child_process';
import { LineEditor } from '../core/line-editor.js';
import {
  CMD_NAME_WIDTH,
  filterSlashCommands,
  shouldShowSlashMenu,
  SLASH_COMMANDS,
  type SlashCommand,
} from '../core/slash-commands.js';

// ---------------------------------------------------------------------------
// U4: @file fuzzy completion helpers
// ---------------------------------------------------------------------------

/** Cached workspace file list — populated once on first @-trigger. */
let cachedFileList: string[] | null = null;
let cachedFileListCwd: string | null = null;

function getWorkspaceFiles(): string[] {
  const cwd = process.cwd();
  if (cachedFileList && cachedFileListCwd === cwd) return cachedFileList;
  try {
    const raw = execSync('git ls-files 2>/dev/null || find . -type f -maxdepth 3', {
      encoding: 'utf-8',
      maxBuffer: 2 * 1024 * 1024,
      timeout: 5_000,
      cwd,
    });
    cachedFileList = raw
      .split('\n')
      .map((f) => f.trim())
      .filter(Boolean);
    cachedFileListCwd = cwd;
    return cachedFileList;
  } catch {
    return [];
  }
}

/** Extract the @-mention token being typed at the cursor position. Returns null if none. */
function extractAtToken(text: string, cursorCol: number): { query: string; startIdx: number } | null {
  // Work on the current line up to cursor
  const lines = text.split('\n');
  // For single-line: cursorCol is within the text. For multi-line, this is simplified.
  const lineText = lines.length === 1 ? text : text;
  const beforeCursor = lineText.slice(0, cursorCol);

  // Walk backwards from cursor to find the @ trigger
  const atIdx = beforeCursor.lastIndexOf('@');
  if (atIdx === -1) return null;

  // Ensure @ is either at the start or preceded by a space
  if (atIdx > 0 && beforeCursor[atIdx - 1] !== ' ' && beforeCursor[atIdx - 1] !== '\n') return null;

  const query = beforeCursor.slice(atIdx + 1);
  // If the query contains a space, the mention is "closed" — don't show menu
  if (query.includes(' ')) return null;

  return { query, startIdx: atIdx };
}

/** Fuzzy-filter files: substring match on the query, case-insensitive. Max 10 results. */
function filterFiles(files: string[], query: string): string[] {
  if (!query) return files.slice(0, 10);
  const lower = query.toLowerCase();
  const results: string[] = [];
  for (const f of files) {
    if (f.toLowerCase().includes(lower)) {
      results.push(f);
      if (results.length >= 10) break;
    }
  }
  return results;
}

/** U1: Vim mode types */
type VimModeState = 'NORMAL' | 'INSERT';

interface InputPromptProps {
  onSubmit: (text: string) => void;
  /** Esc with no menu open while a turn is running (`dimmed`). */
  onInterrupt?: () => void;
  /** Additional slash commands (e.g. custom commands from .agent/commands/). */
  extraCommands?: ReadonlyArray<SlashCommand>;
  /** When true, renders the prompt in dim color (visible but inactive during execution). */
  dimmed?: boolean;
  /** U1: When true, enables vim-style keybindings in the input prompt. */
  vimMode?: boolean;
}

export const InputPrompt: React.FC<InputPromptProps> = ({ onSubmit, onInterrupt, extraCommands = [], dimmed, vimMode = false }) => {
  const [editor] = useState(() => new LineEditor());
  // We mirror editor state in React to trigger re-renders
  const [editorState, setEditorState] = useState({
    text: '',
    cursor: { row: 0, col: 0 },
    lineCount: 1,
  });

  // U1: Vim mode state
  const [vimState, setVimState] = useState<VimModeState>('NORMAL');
  const [pendingD, setPendingD] = useState(false); // waiting for second 'd' in 'dd'

  // Reset vim state when vimMode is toggled off
  useEffect(() => {
    if (!vimMode) {
      setVimState('NORMAL');
      setPendingD(false);
    }
  }, [vimMode]);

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

  // T3-1: Reverse history search (Ctrl+R)
  const [reverseSearch, setReverseSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMatchIdx, setSearchMatchIdx] = useState(0);

  // U4: @file fuzzy completion
  const [fileMenuActive, setFileMenuActive] = useState(false);
  const [fileMenuItems, setFileMenuItems] = useState<string[]>([]);
  const [fileMenuSelectedIdx, setFileMenuSelectedIdx] = useState(0);

  /** Sync file menu state based on current editor text + cursor. */
  const syncFileMenu = useCallback((text: string, col: number) => {
    const atToken = extractAtToken(text, col);
    if (atToken) {
      const files = getWorkspaceFiles();
      const filtered = filterFiles(files, atToken.query);
      setFileMenuActive(filtered.length > 0);
      setFileMenuItems(filtered);
      setFileMenuSelectedIdx(0);
    } else {
      setFileMenuActive(false);
      setFileMenuItems([]);
      setFileMenuSelectedIdx(0);
    }
  }, []);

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
      // A turn is running: plain text is queued for the agent (App), but slash and ! commands
      // stay as a draft until the turn ends.
      if (dimmed && /^[/!]/.test(text.trim())) return;
      if (text.trim()) {
        historyRef.current.push(text);
        if (historyRef.current.length > 100) historyRef.current.shift();
      }
      editor.reset();
      histIdxRef.current = -1;
      savedDraftRef.current = '';
      setMenuActive(false);
      setMenuSelectedIdx(0);
      setFileMenuActive(false);
      setFileMenuItems([]);
      setFileMenuSelectedIdx(0);
      // U1: Reset to NORMAL mode after submit
      setVimState('NORMAL');
      setPendingD(false);
      updateState();
      onSubmit(text);
    },
    [editor, onSubmit, updateState, dimmed],
  );

  /** U4: Accept the currently selected file from the @-completion menu. */
  const acceptFileCompletion = useCallback(() => {
    if (!fileMenuActive || fileMenuItems.length === 0) return;
    const selectedFile = fileMenuItems[fileMenuSelectedIdx];
    const text = editor.text;
    const cursor = editor.getCursor();
    // Find the absolute cursor position within the full text
    const lines = text.split('\n');
    let absCol = 0;
    for (let i = 0; i < cursor.row; i++) absCol += lines[i].length + 1; // +1 for newline
    absCol += cursor.col;

    const atToken = extractAtToken(text, absCol);
    if (!atToken) return;

    // Replace @query with @path/to/file
    const before = text.slice(0, atToken.startIdx);
    const after = text.slice(absCol);
    const replacement = `@${selectedFile}`;
    const newText = before + replacement + after;

    editor.setContent(newText);
    // Move cursor to end of the inserted file path
    // We need to set cursor to the position after the replacement
    const newCursorPos = atToken.startIdx + replacement.length;
    // setContent resets cursor to end, so we need to position it properly
    // For simplicity, the cursor ends up at end of text which is fine
    setFileMenuActive(false);
    setFileMenuItems([]);
    setFileMenuSelectedIdx(0);
    syncMenu(editor.text, editor.lineCount);
    updateState();
  }, [editor, fileMenuActive, fileMenuItems, fileMenuSelectedIdx, syncMenu, updateState]);

  // U1: Handle vim NORMAL mode keys. Returns true if key was consumed.
  const handleVimNormal = useCallback((input: string, key: import('ink').Key): boolean => {
    // Cancel pending 'd' if a different key is pressed
    if (pendingD && input !== 'd') {
      setPendingD(false);
    }

    // Enter submits in NORMAL mode too
    if (key.return || input === '\r' || input === '\n') {
      if (menuActive && menuItems.length > 0) {
        submit(menuItems[menuSelectedIdx].name);
      } else {
        submit(editor.text);
      }
      return true;
    }

    // Motion keys
    if (input === 'h') {
      editor.moveLeft();
      updateState();
      return true;
    }
    if (input === 'l') {
      editor.moveRight();
      updateState();
      return true;
    }
    if (input === 'j') {
      if (editor.lineCount > 1) {
        editor.moveDown();
      }
      updateState();
      return true;
    }
    if (input === 'k') {
      if (editor.lineCount > 1) {
        editor.moveUp();
      }
      updateState();
      return true;
    }
    if (input === 'w') {
      editor.moveWordRight();
      updateState();
      return true;
    }
    if (input === 'b') {
      editor.moveWordLeft();
      updateState();
      return true;
    }
    if (input === '0') {
      editor.moveToLineStart();
      updateState();
      return true;
    }
    if (input === '$') {
      editor.moveToLineEnd();
      updateState();
      return true;
    }

    // Delete char at cursor
    if (input === 'x') {
      editor.deleteForward();
      syncMenu(editor.text, editor.lineCount);
      updateState();
      return true;
    }

    // dd — delete current line
    if (input === 'd') {
      if (pendingD) {
        // Second 'd' — delete current line
        setPendingD(false);
        editor.moveToLineStart();
        editor.deleteToLineEnd();
        // If there was content and a newline after, merge lines via backspace or delete
        if (editor.lineCount > 1) {
          editor.deleteForward(); // merge next line up
        }
        syncMenu(editor.text, editor.lineCount);
        updateState();
        return true;
      }
      setPendingD(true);
      return true;
    }

    // Enter INSERT mode
    if (input === 'i') {
      setVimState('INSERT');
      return true;
    }
    if (input === 'a') {
      editor.moveRight();
      updateState();
      setVimState('INSERT');
      return true;
    }
    if (input === 'A') {
      editor.moveToLineEnd();
      updateState();
      setVimState('INSERT');
      return true;
    }
    if (input === 'o') {
      editor.moveToLineEnd();
      editor.newline();
      updateState();
      setVimState('INSERT');
      return true;
    }

    // Escape stays in NORMAL
    if (key.escape) {
      return true;
    }

    return false;
  }, [editor, menuActive, menuItems, menuSelectedIdx, pendingD, submit, syncMenu, updateState]);

  useInput((input, key) => {
    // U1: Vim mode key dispatch
    if (vimMode) {
      if (vimState === 'NORMAL') {
        if (handleVimNormal(input, key)) return;
        // Unhandled keys in NORMAL mode are ignored
        return;
      }
      // INSERT mode: Escape returns to NORMAL
      if (key.escape) {
        setVimState('NORMAL');
        // Dismiss menus on escape too
        if (fileMenuActive) {
          setFileMenuActive(false);
          setFileMenuItems([]);
          setFileMenuSelectedIdx(0);
        }
        if (menuActive) {
          setMenuActive(false);
        }
        return;
      }
      // INSERT mode: fall through to normal key handling below
    }

    // Enter / Shift+Enter
    if (key.return || input === '\r' || input === '\n') {
      if (key.shift) {
        setMenuActive(false);
        setFileMenuActive(false);
        editor.newline();
        updateState();
      } else if (fileMenuActive && fileMenuItems.length > 0) {
        acceptFileCompletion();
      } else if (menuActive && menuItems.length > 0) {
        submit(menuItems[menuSelectedIdx].name);
      } else {
        submit(editor.text);
      }
      return;
    }

    // Tab: select from menu or file completion
    if (key.tab) {
      if (fileMenuActive && fileMenuItems.length > 0) {
        acceptFileCompletion();
        return;
      }
      if (menuActive && menuItems.length > 0) {
        submit(menuItems[menuSelectedIdx].name);
      }
      return;
    }

    // Escape: dismiss a menu, otherwise interrupt the running turn
    if (key.escape) {
      if (fileMenuActive) {
        setFileMenuActive(false);
        setFileMenuItems([]);
        setFileMenuSelectedIdx(0);
        return;
      }
      if (menuActive) {
        setMenuActive(false);
        return;
      }
      if (dimmed) onInterrupt?.();
      return;
    }

    // Backspace — also handles key.delete because on Linux, Ink maps \x7f
    // (physical Backspace) to key.delete=true with input='', bypassing the
    // input==='\u007f' check. Both cases should delete the character before
    // the cursor. Forward-delete is still available via Ctrl+D.
    if (key.backspace || key.delete || input === '\u007f' || input === '\b') {
      editor.backspace();
      syncMenu(editor.text, editor.lineCount);
      const cur = editor.getCursor();
      const lines = editor.text.split('\n');
      let absCol = 0;
      for (let i = 0; i < cur.row; i++) absCol += lines[i].length + 1;
      absCol += cur.col;
      syncFileMenu(editor.text, absCol);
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
      if (fileMenuActive && fileMenuItems.length > 0) {
        setFileMenuSelectedIdx((prev) => (prev - 1 + fileMenuItems.length) % fileMenuItems.length);
        return;
      }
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
      if (fileMenuActive && fileMenuItems.length > 0) {
        setFileMenuSelectedIdx((prev) => (prev + 1) % fileMenuItems.length);
        return;
      }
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

    // T3-1: Reverse search mode handling
    if (reverseSearch) {
      if (key.escape) {
        setReverseSearch(false);
        setSearchQuery('');
        return;
      }
      if (key.return || input === '\r' || input === '\n') {
        // Accept the current match
        setReverseSearch(false);
        setSearchQuery('');
        return;
      }
      if (key.ctrl && input === 'r') {
        // Cycle to next match
        setSearchMatchIdx(prev => prev + 1);
        const matches = historyRef.current.filter(h =>
          h.toLowerCase().includes(searchQuery.toLowerCase())
        );
        if (matches.length > 0) {
          const idx = (searchMatchIdx + 1) % matches.length;
          setSearchMatchIdx(idx);
          editor.setContent(matches[matches.length - 1 - idx]);
          updateState();
        }
        return;
      }
      if (key.backspace || key.delete || input === '\u007f' || input === '\b') {
        const newQuery = searchQuery.slice(0, -1);
        setSearchQuery(newQuery);
        setSearchMatchIdx(0);
        if (newQuery) {
          const matches = historyRef.current.filter(h =>
            h.toLowerCase().includes(newQuery.toLowerCase())
          );
          if (matches.length > 0) {
            editor.setContent(matches[matches.length - 1]);
            updateState();
          }
        }
        return;
      }
      if (input && !key.meta && !key.ctrl) {
        const newQuery = searchQuery + input;
        setSearchQuery(newQuery);
        setSearchMatchIdx(0);
        const matches = historyRef.current.filter(h =>
          h.toLowerCase().includes(newQuery.toLowerCase())
        );
        if (matches.length > 0) {
          editor.setContent(matches[matches.length - 1]);
          updateState();
        }
        return;
      }
      return;
    }

    // Ctrl shortcuts
    if (key.ctrl) {
      // T3-1: Ctrl+R enters reverse search mode
      if (input === 'r') {
        setReverseSearch(true);
        setSearchQuery('');
        setSearchMatchIdx(0);
        return;
      }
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
      // U4: Sync @file completion menu after character insertion
      const cur = editor.getCursor();
      const lines = editor.text.split('\n');
      let absCol = 0;
      for (let i = 0; i < cur.row; i++) absCol += lines[i].length + 1;
      absCol += cur.col;
      syncFileMenu(editor.text, absCol);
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

      {reverseSearch && (
        <Text dimColor>
          {'  reverse-i-search: '}{searchQuery}{'_'}
          {(() => {
            const matches = historyRef.current.filter(h =>
              h.toLowerCase().includes(searchQuery.toLowerCase())
            );
            return matches.length > 0 ? ` (${searchMatchIdx + 1}/${matches.length})` : ' (no matches)';
          })()}
        </Text>
      )}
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
      {/* U4: @file fuzzy completion dropdown */}
      {fileMenuActive && fileMenuItems.length > 0 &&
        fileMenuItems.map((file, i) => {
          const selected = i === fileMenuSelectedIdx;
          const selector = selected ? chalk.cyan.bold('❯') : ' ';
          const fileStr = selected ? chalk.cyan.bold(file) : chalk.white(file);
          return (
            <Text key={file}>
              {'  '}
              {selector} {fileStr}
            </Text>
          );
        })}
      {fileMenuActive && fileMenuItems.length === 0 && <Text dimColor>  No matching files</Text>}
      {/* U1: Vim mode indicator */}
      {vimMode && (
        <Text dimColor>
          {'  '}{vimState === 'NORMAL' ? '-- NORMAL --' : '-- INSERT --'}
        </Text>
      )}
    </Box>
  );
};
