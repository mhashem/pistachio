/**
 * Pure in-memory line editor buffer.
 * Zero terminal I/O — fully unit-testable.
 *
 * Used by the raw-mode collectInput() in cli.ts to track text and cursor
 * state independently of any readline interface, eliminating the ANSI-code
 * cursor miscalculation that broke Delete (BUG-010) and right-arrow (BUG-011).
 */
export class LineEditor {
  private lines: string[] = [''];
  private row = 0;
  private col = 0;

  // ── Queries ───────────────────────────────────────────────────────────────

  /** Full text content, lines joined with '\n'. */
  get text(): string {
    return this.lines.join('\n');
  }

  /** Number of lines in the buffer. */
  get lineCount(): number {
    return this.lines.length;
  }

  /** Current cursor position. */
  getCursor(): { row: number; col: number } {
    return { row: this.row, col: this.col };
  }

  /** Content of a specific row. */
  getLine(r: number): string {
    return this.lines[r] ?? '';
  }

  // ── Mutations ─────────────────────────────────────────────────────────────

  /** Clear buffer and reset cursor to (0, 0). */
  reset(): void {
    this.lines = [''];
    this.row = 0;
    this.col = 0;
  }

  /**
   * Load existing text (e.g. from history navigation).
   * Cursor moves to the end of the last line.
   */
  setContent(text: string): void {
    this.lines = text.length > 0 ? text.split('\n') : [''];
    if (this.lines.length === 0) this.lines = [''];
    this.row = this.lines.length - 1;
    this.col = this.lines[this.row].length;
  }

  /** Insert one or more printable characters at the cursor position. */
  insert(char: string): void {
    const line = this.lines[this.row];
    this.lines[this.row] = line.slice(0, this.col) + char + line.slice(this.col);
    this.col += char.length;
  }

  /**
   * ⌫ Backspace — delete the character immediately BEFORE the cursor.
   * When at col 0, merges the current line into the previous one.
   */
  backspace(): void {
    if (this.col > 0) {
      const line = this.lines[this.row];
      this.lines[this.row] = line.slice(0, this.col - 1) + line.slice(this.col);
      this.col--;
    } else if (this.row > 0) {
      const prevLen = this.lines[this.row - 1].length;
      this.lines[this.row - 1] += this.lines[this.row];
      this.lines.splice(this.row, 1);
      this.row--;
      this.col = prevLen;
    }
  }

  /**
   * ⌦ Forward-delete — delete the character AT the cursor.
   * When at the end of a line, merges the next line into this one.
   *
   * (BUG-010 fix: readline miscounted cursor position due to ANSI codes,
   *  causing this to act like backspace or do nothing.)
   */
  deleteForward(): void {
    const line = this.lines[this.row];
    if (this.col < line.length) {
      this.lines[this.row] = line.slice(0, this.col) + line.slice(this.col + 1);
    } else if (this.row < this.lines.length - 1) {
      this.lines[this.row] = line + this.lines[this.row + 1];
      this.lines.splice(this.row + 1, 1);
    }
  }

  /**
   * Shift+Enter — split the current line at the cursor.
   * Content before cursor stays on the current row; content after
   * moves to a new row below.
   */
  newline(): void {
    const line = this.lines[this.row];
    const before = line.slice(0, this.col);
    const after = line.slice(this.col);
    this.lines[this.row] = before;
    this.lines.splice(this.row + 1, 0, after);
    this.row++;
    this.col = 0;
  }

  // ── Cursor movement ───────────────────────────────────────────────────────

  /**
   * Move cursor one position to the left.
   * Wraps to the end of the previous line when at col 0.
   *
   * (BUG-011 fix: readline cursor tracker was desynchronised from the real
   *  visual position, so subsequent inserts/deletes hit wrong columns.)
   */
  moveLeft(): void {
    if (this.col > 0) {
      this.col--;
    } else if (this.row > 0) {
      this.row--;
      this.col = this.lines[this.row].length;
    }
  }

  /**
   * Move cursor one position to the right.
   * Wraps to col 0 of the next line when at the end of a line.
   *
   * (BUG-011 fix: same root cause as moveLeft above.)
   */
  moveRight(): void {
    const line = this.lines[this.row];
    if (this.col < line.length) {
      this.col++;
    } else if (this.row < this.lines.length - 1) {
      this.row++;
      this.col = 0;
    }
  }

  /** Move cursor up one row, clamping col to the new line length. */
  moveUp(): void {
    if (this.row > 0) {
      this.row--;
      this.col = Math.min(this.col, this.lines[this.row].length);
    }
  }

  /** Move cursor down one row, clamping col to the new line length. */
  moveDown(): void {
    if (this.row < this.lines.length - 1) {
      this.row++;
      this.col = Math.min(this.col, this.lines[this.row].length);
    }
  }

  /** Move cursor to the start of the current line (Home / Ctrl+A). */
  moveToLineStart(): void {
    this.col = 0;
  }

  /** Move cursor to the end of the current line (End / Ctrl+E). */
  moveToLineEnd(): void {
    this.col = this.lines[this.row].length;
  }

  /**
   * Alt+Left / Ctrl+Left — move back to the start of the previous word.
   * Skips trailing whitespace, then skips the word characters.
   */
  moveWordLeft(): void {
    if (this.col === 0 && this.row > 0) {
      this.row--;
      this.col = this.lines[this.row].length;
      return;
    }
    const line = this.lines[this.row];
    let pos = this.col;
    while (pos > 0 && /\s/.test(line[pos - 1])) pos--;
    while (pos > 0 && /\S/.test(line[pos - 1])) pos--;
    this.col = pos;
  }

  /**
   * Alt+Right / Ctrl+Right — move forward to the end of the current/next word.
   * Skips the current word characters, then trailing whitespace.
   */
  moveWordRight(): void {
    const line = this.lines[this.row];
    if (this.col === line.length && this.row < this.lines.length - 1) {
      this.row++;
      this.col = 0;
      return;
    }
    let pos = this.col;
    // Skip any leading whitespace, then skip to end of the next word
    while (pos < line.length && /\s/.test(line[pos])) pos++;
    while (pos < line.length && /\S/.test(line[pos])) pos++;
    this.col = pos;
  }

  /** Ctrl+U — delete from the start of the line to the cursor. */
  deleteToLineStart(): void {
    this.lines[this.row] = this.lines[this.row].slice(this.col);
    this.col = 0;
  }

  /** Ctrl+K — delete from the cursor to the end of the line. */
  deleteToLineEnd(): void {
    this.lines[this.row] = this.lines[this.row].slice(0, this.col);
  }
}
