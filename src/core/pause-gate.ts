/**
 * PauseGate — Promise-based barrier for cooperative pause/resume.
 *
 * When not paused, waitIfPaused() resolves immediately (zero overhead).
 * When paused, waitIfPaused() blocks until resume() is called.
 *
 * Used by:
 * - ai-sdk-adapter.ts: checks before each tool execution
 * - scheduler.ts: checks at top of each loop iteration
 */

export class PauseGate {
  private paused = false;
  private resolve: (() => void) | null = null;
  private promise: Promise<void> | null = null;

  /**
   * Pause execution. All subsequent waitIfPaused() calls will block.
   */
  pause(): void {
    if (this.paused) return;
    this.paused = true;
    this.promise = new Promise((res) => {
      this.resolve = res;
    });
  }

  /**
   * Resume execution. All blocked waitIfPaused() calls will resolve.
   */
  resume(): void {
    if (!this.paused) return;
    this.paused = false;
    this.resolve?.();
    this.resolve = null;
    this.promise = null;
  }

  /**
   * Block if paused. Returns immediately when not paused (zero overhead).
   */
  async waitIfPaused(): Promise<void> {
    if (!this.paused || !this.promise) return;
    await this.promise;
  }

  get isPaused(): boolean {
    return this.paused;
  }
}
