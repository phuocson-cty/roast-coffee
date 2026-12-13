import { useEffect, useRef } from 'react';
import { warnsOnDiscard } from '../review/discard';

/**
 * Calls `warn` when the component is taken off the screen with unsaved typing (a Charge takes the strip away, First Crack
 * takes a chip away). `form` is read at that moment, from the last render.
 */
export function useDiscardWarning(form: () => Parameters<typeof warnsOnDiscard>[0], warn: () => void): void {
  const latest = useRef({ form, warn });
  latest.current = { form, warn };
  useEffect(
    () => () => {
      if (warnsOnDiscard(latest.current.form())) latest.current.warn();
    },
    [],
  );
}
