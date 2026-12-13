/**
 * Bookkeeping for a dialog that can be closed and opened again while a request is still on its way: each opening has its own
 * token, one submit runs at a time per opening, and an answer that comes back after the dialog closed (or opened anew) can
 * be told apart (`current`) so it never touches the newer dialog.
 */
export interface Openings {
  /** A new opening: a new token, nothing in flight. */
  open(): void;
  close(): void;
  /** Starts a submit: its token, or null when nothing is open or one is already running in this opening. */
  begin(): number | null;
  /** Whether `token` still belongs to the opening that is open now. */
  current(token: number): boolean;
  /** A submit ended; frees the guard only when it belongs to the opening that is open now. */
  end(token: number): void;
}

export function createOpenings(): Openings {
  let token = 0;
  let isOpen = false;
  let busy = false;
  return {
    open() {
      token += 1;
      isOpen = true;
      busy = false;
    },
    close() {
      token += 1;
      isOpen = false;
      busy = false;
    },
    begin() {
      if (!isOpen || busy) return null;
      busy = true;
      return token;
    },
    current: (t) => isOpen && t === token,
    end(t) {
      if (t === token) busy = false;
    },
  };
}
