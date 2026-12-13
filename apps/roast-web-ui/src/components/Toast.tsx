import { useCallback, useEffect, useState } from 'react';
import type { ViewModel } from '@roast/client';
import type { Locale } from '@roast/i18n';
import { localizeDecimals } from '../numfmt';

const SHOW_MS = 6000;

type Message = NonNullable<ViewModel['message']>;

/** The message to show now: the view's latest, for a few seconds (an error a little longer), or until it is tapped away. */
export function useToast(message: ViewModel['message']): { shown: Message | null; dismiss(): void } {
  const [hiddenAt, setHiddenAt] = useState<number | null>(null);

  useEffect(() => {
    if (!message) return;
    setHiddenAt(null);
    const timer = setTimeout(() => setHiddenAt(message.at), message.kind === 'error' ? SHOW_MS * 1.5 : SHOW_MS);
    return () => clearTimeout(timer);
  }, [message]);

  const dismiss = useCallback(() => setHiddenAt(message?.at ?? null), [message]);
  return { shown: message && hiddenAt !== message.at ? message : null, dismiss };
}

export function Toast({ message, locale, onDismiss }: { message: Message | null; locale: Locale; onDismiss(): void }) {
  if (!message) return null;
  return (
    <div className={message.kind === 'error' ? 'toast error' : 'toast'} role={message.kind === 'error' ? 'alert' : 'status'} onClick={onDismiss}>
      {localizeDecimals(locale, message.text)}
    </div>
  );
}
