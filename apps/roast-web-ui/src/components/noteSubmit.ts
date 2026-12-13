/** What the note box should send now: the trimmed note, or null (blank, box disabled, or a send is already out: a double tap). */
export function noteToSend(v: { text: string; enabled: boolean; busy: boolean }): string | null {
  const text = v.text.trim();
  return v.enabled && !v.busy && text !== '' ? text : null;
}

/**
 * The field's text once the send is answered. A note that went out clears it; a note that failed stays exactly as typed; and text
 * typed while the send was out (the field no longer holds what was sent) is never thrown away.
 */
export function textAfterSend(current: string, sent: string, ok: boolean): string {
  return ok && current.trim() === sent ? '' : current;
}

/**
 * Whether the field gives up focus once the send is answered (the keyboard closes and the shortcuts work again): after a send
 * that worked, unless something new is being typed. The field may be empty already.
 */
export function blursAfterSend(current: string, sent: string, ok: boolean): boolean {
  return ok && (current.trim() === '' || current.trim() === sent);
}
