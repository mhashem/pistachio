/**
 * LineEditor tests — written BEFORE the implementation (TDD / RED → GREEN).
 *
 * These tests document the exact behaviour that was BROKEN in the previous
 * readline-based collectInput:
 *
 *   BUG-010 — Delete key (forward-delete) did nothing / deleted wrong char
 *             because readline's cursor tracking was confused by ANSI codes.
 *
 *   BUG-011 — Right-arrow moved the terminal cursor visually but readline's
 *             internal col counter was wrong (same ANSI confusion), so the
 *             next insert / backspace operated at the wrong position.
 *
 * Both are now tested against LineEditor's pure buffer logic, which has no
 * dependency on readline or terminal state.
 */

import {beforeEach, describe, expect, it} from 'vitest';
import {LineEditor} from '../line-editor.js';

describe('LineEditor', () => {
  let ed: LineEditor;

  beforeEach(() => {
    ed = new LineEditor();
  });

  // ── insert ────────────────────────────────────────────────────────────────

  it('inserts characters sequentially and advances cursor', () => {
    ed.insert('h');
    ed.insert('i');
    expect(ed.text).toBe('hi');
    expect(ed.getCursor()).toEqual({row: 0, col: 2});
  });

  it('inserts character in the middle of a line', () => {
    ed.setContent('hllo');       // cursor at col 4
    ed.moveToLineStart();        // col 0
    ed.moveRight();              // col 1 — after 'h'
    ed.insert('e');
    expect(ed.text).toBe('hello');
    expect(ed.getCursor()).toEqual({row: 0, col: 2});
  });

  // ── backspace ─────────────────────────────────────────────────────────────

  it('backspace deletes the character immediately before the cursor', () => {
    ed.setContent('hello');      // col 5
    ed.backspace();
    expect(ed.text).toBe('hell');
    expect(ed.getCursor()).toEqual({row: 0, col: 4});
  });

  it('backspace at col 0 merges with the previous line', () => {
    ed.setContent('first\nsecond'); // cursor: row 1, col 6
    ed.moveToLineStart();           // col 0
    ed.backspace();                 // merge with 'first'
    expect(ed.text).toBe('firstsecond');
    expect(ed.getCursor()).toEqual({row: 0, col: 5});
  });

  it('backspace is a no-op at the very beginning', () => {
    ed.setContent('hi');
    ed.moveToLineStart();
    ed.backspace();
    expect(ed.text).toBe('hi');
    expect(ed.getCursor()).toEqual({row: 0, col: 0});
  });

  // ── deleteForward — BUG-010 ────────────────────────────────────────────────
  // These tests document the behaviour that was broken: the Delete key must
  // remove the character AT the cursor, not before it.

  it('[BUG-010] deleteForward removes the character AT the cursor (col 0)', () => {
    ed.setContent('hello');
    ed.moveToLineStart();   // cursor before 'h'
    ed.deleteForward();     // should delete 'h'
    expect(ed.text).toBe('ello');
    expect(ed.getCursor()).toEqual({row: 0, col: 0});
  });

  it('[BUG-010] deleteForward removes the character AT the cursor (mid-line)', () => {
    ed.setContent('hello');
    ed.moveToLineStart();
    ed.moveRight();          // col 1 — cursor between 'h' and 'e'
    ed.moveRight();          // col 2 — cursor between 'e' and 'l'
    ed.deleteForward();      // should delete first 'l'
    expect(ed.text).toBe('helo');
    expect(ed.getCursor()).toEqual({row: 0, col: 2});
  });

  it('[BUG-010] deleteForward at end of line merges with the next line', () => {
    ed.setContent('first\nsecond'); // cursor: row 1, col 6
    ed.moveUp();                    // row 0
    ed.moveToLineEnd();             // col 5 (end of 'first')
    ed.deleteForward();             // merge
    expect(ed.text).toBe('firstsecond');
    expect(ed.getCursor()).toEqual({row: 0, col: 5});
  });

  it('[BUG-010] deleteForward at the very end is a no-op', () => {
    ed.setContent('hi'); // cursor at col 2 (end)
    ed.deleteForward();
    expect(ed.text).toBe('hi');
    expect(ed.getCursor()).toEqual({row: 0, col: 2});
  });

  // ── moveRight — BUG-011 ───────────────────────────────────────────────────
  // These tests document the behaviour that was broken: right-arrow must
  // advance the editor's internal col counter so subsequent edits are correct.

  it('[BUG-011] moveRight advances the cursor by one', () => {
    ed.setContent('hello');
    ed.moveToLineStart();
    ed.moveRight();
    expect(ed.getCursor()).toEqual({row: 0, col: 1});
    ed.moveRight();
    expect(ed.getCursor()).toEqual({row: 0, col: 2});
  });

  it('[BUG-011] insert after moveRight places character at correct position', () => {
    ed.setContent('hllo');
    ed.moveToLineStart();
    ed.moveRight();      // col 1, between 'h' and 'l'
    ed.insert('e');      // should produce 'hello', not 'hello' at wrong offset
    expect(ed.text).toBe('hello');
    expect(ed.getCursor()).toEqual({row: 0, col: 2});
  });

  it('[BUG-011] backspace after moveRight deletes the character before cursor', () => {
    ed.setContent('hello');
    ed.moveToLineStart();
    ed.moveRight(); ed.moveRight(); ed.moveRight(); // col 3, after 'hel'
    ed.backspace();  // should delete 'l' at position 2
    expect(ed.text).toBe('helo');
    expect(ed.getCursor()).toEqual({row: 0, col: 2});
  });

  it('[BUG-011] moveRight at end of line wraps to the next line', () => {
    ed.setContent('a\nb');
    ed.moveUp();         // row 0, col preserved (min(1, 1) = 1 = end of 'a')
    ed.moveToLineEnd();  // col 1
    ed.moveRight();      // should wrap to row 1, col 0
    expect(ed.getCursor()).toEqual({row: 1, col: 0});
  });

  it('[BUG-011] moveRight at the very end is a no-op', () => {
    ed.setContent('hi');  // cursor at col 2 (end)
    ed.moveRight();
    expect(ed.getCursor()).toEqual({row: 0, col: 2});
  });

  // ── moveLeft ──────────────────────────────────────────────────────────────

  it('moveLeft retreats the cursor by one', () => {
    ed.setContent('hello');  // col 5
    ed.moveLeft();
    expect(ed.getCursor()).toEqual({row: 0, col: 4});
  });

  it('moveLeft at col 0 wraps to end of previous line', () => {
    ed.setContent('a\nb'); // cursor: row 1, col 1
    ed.moveToLineStart();  // col 0
    ed.moveLeft();         // should go to row 0, col 1
    expect(ed.getCursor()).toEqual({row: 0, col: 1});
  });

  it('moveLeft at the very beginning is a no-op', () => {
    ed.setContent('hi');
    ed.moveToLineStart();
    ed.moveLeft();
    expect(ed.getCursor()).toEqual({row: 0, col: 0});
  });

  // ── newline (Shift+Enter) ─────────────────────────────────────────────────

  it('newline splits the line at cursor position', () => {
    ed.setContent('helloworld');
    ed.moveToLineStart();
    // advance 5 chars to split between 'hello' and 'world'
    for (let i = 0; i < 5; i++) ed.moveRight();
    ed.newline();
    expect(ed.text).toBe('hello\nworld');
    expect(ed.getCursor()).toEqual({row: 1, col: 0});
  });

  it('newline at the start of a line inserts an empty line above content', () => {
    ed.setContent('hello');
    ed.moveToLineStart();
    ed.newline();
    expect(ed.text).toBe('\nhello');
    expect(ed.getCursor()).toEqual({row: 1, col: 0});
  });

  it('newline at the end of a line appends an empty line', () => {
    ed.setContent('hello'); // cursor at end (col 5)
    ed.newline();
    expect(ed.text).toBe('hello\n');
    expect(ed.getCursor()).toEqual({row: 1, col: 0});
  });

  it('supports multiple sequential newlines', () => {
    ed.insert('a');
    ed.newline();
    ed.insert('b');
    ed.newline();
    ed.insert('c');
    expect(ed.text).toBe('a\nb\nc');
    expect(ed.getCursor()).toEqual({row: 2, col: 1});
  });

  // ── moveUp / moveDown ─────────────────────────────────────────────────────

  it('moveUp goes to the previous row, clamping col', () => {
    ed.setContent('hi\nlong line'); // cursor: row 1, col 9
    ed.moveUp();
    expect(ed.getCursor()).toEqual({row: 0, col: 2}); // clamps to end of 'hi'
  });

  it('moveDown goes to the next row, clamping col', () => {
    ed.setContent('long line\nhi'); // cursor: row 1, col 2
    ed.moveUp();                    // row 0, col min(2,9) = 2
    ed.moveToLineEnd();             // col 9
    ed.moveDown();                  // row 1, col min(9,2) = 2
    expect(ed.getCursor()).toEqual({row: 1, col: 2});
  });

  // ── setContent ────────────────────────────────────────────────────────────

  it('setContent loads text and positions cursor at end', () => {
    ed.setContent('hello world');
    expect(ed.text).toBe('hello world');
    expect(ed.getCursor()).toEqual({row: 0, col: 11});
  });

  it('setContent handles multi-line text', () => {
    ed.setContent('line1\nline2');
    expect(ed.getCursor()).toEqual({row: 1, col: 5});
  });

  it('setContent with empty string resets to empty buffer', () => {
    ed.setContent('something');
    ed.setContent('');
    expect(ed.text).toBe('');
    expect(ed.getCursor()).toEqual({row: 0, col: 0});
  });

  // ── deleteToLineStart / deleteToLineEnd ───────────────────────────────────

  it('deleteToLineStart removes text from start to cursor', () => {
    ed.setContent('hello world'); // col 11
    for (let i = 0; i < 5; i++) ed.moveLeft(); // col 6 — before 'world'
    ed.deleteToLineStart();
    expect(ed.text).toBe('world');
    expect(ed.getCursor()).toEqual({row: 0, col: 0});
  });

  it('deleteToLineEnd removes text from cursor to end', () => {
    ed.setContent('hello world');
    ed.moveToLineStart();
    for (let i = 0; i < 5; i++) ed.moveRight(); // col 5 — after 'hello'
    ed.deleteToLineEnd();
    expect(ed.text).toBe('hello');
    expect(ed.getCursor()).toEqual({row: 0, col: 5});
  });

  // ── word movement ─────────────────────────────────────────────────────────

  it('moveWordLeft jumps to start of previous word', () => {
    ed.setContent('hello world'); // col 11
    ed.moveWordLeft();            // col 6 (start of 'world')
    expect(ed.getCursor()).toEqual({row: 0, col: 6});
    ed.moveWordLeft();            // col 0 (start of 'hello')
    expect(ed.getCursor()).toEqual({row: 0, col: 0});
  });

  it('moveWordRight jumps to end of current word', () => {
    ed.setContent('hello world');
    ed.moveToLineStart();          // col 0
    ed.moveWordRight();            // col 5 (past 'hello')
    expect(ed.getCursor()).toEqual({row: 0, col: 5});
    ed.moveWordRight();            // col 11 (past ' world')
    expect(ed.getCursor()).toEqual({row: 0, col: 11});
  });

  // ── reset ─────────────────────────────────────────────────────────────────

  it('reset clears all content and cursor', () => {
    ed.setContent('some content with multiple lines\nand more');
    ed.reset();
    expect(ed.text).toBe('');
    expect(ed.getCursor()).toEqual({row: 0, col: 0});
    expect(ed.lineCount).toBe(1);
  });
});
