/**
 * Bridges the AI SDK adapter's SpinnerFns with React state.
 *
 * The SpinnerFns object is created in cli.ts at startup and captured by
 * adaptTools(). This hook wires those mutable callbacks to dispatch
 * SET_SPINNER actions so the Ink UI can show/hide the spinner.
 */
import { useEffect } from 'react';
import type { SpinnerFns } from '../../tools/ai-sdk-adapter.js';

export function useSpinner(
  spinnerFns: SpinnerFns,
  setSpinner: (text: string | null) => void,
): void {
  useEffect(() => {
    const origStop = spinnerFns.stop;
    const origStart = spinnerFns.start;
    spinnerFns.stop = () => {
      setSpinner(null);
      origStop();
    };
    spinnerFns.start = (text: string) => {
      setSpinner(text);
      origStart(text);
    };
  }, [spinnerFns, setSpinner]);
}
