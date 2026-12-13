import type { SessionState } from '@roast/core';
import type { Locale, MessageKey } from '@roast/i18n';
import { BATCH_KG, isEmailAddress, LOT_MAX, type Command } from '@roast/protocol/browser';
import type { Intent, Mode } from './keys.js';
import { MARK_SLOTS, type Pill, type PillId } from './pills.js';
import type { ViewModel } from './state.js';

/** The only dialog left in the flow; a note is logged from the field behind the note button, with no dialog. */
export type PromptKind = 'email';

export interface FlowState {
  mode: Mode;
  pills: Pill[];
  /** The next expected slot: the pill Enter runs. */
  defaultIndex: number;
  defaultId: PillId | null;
  defaultChangedAt: number;
  armed: { pill: 'drop' | 'abort'; at: number; batchId: string | null } | null;
  inFlight: boolean;
  /** The session state the last input saw (null before the first one): a change of it is what starts the Charge guard. */
  viewState: SessionState | null;
  /** When the state last became IDLE or SUMMARY, on the caller's clock; negative infinity when it never changed under this flow. */
  restAt: number;
  /** `sending`: the email prompt's send is in flight; the prompt closes on an ok result and stays on a failure. */
  prompt: {
    kind: PromptKind;
    field: number;
    values: string[];
    sending?: true;
    /** The email prompt: the batch it was opened on, so the report cannot go out for a batch that appeared meanwhile. */
    batchId?: string;
    /** The email prompt: when it opened. An Enter within 400 ms of that is a bounce of the Enter that opened it. */
    openedAt?: number;
  } | null;
  error: MessageKey | null;
}

export type FlowInput =
  | { type: 'pills'; pills: Pill[]; defaultIndex: number; now: number } // whenever pillsFor(view) output changes
  | { type: 'intent'; intent: Intent; now: number }
  // `locale`: the language picked for the report, in the email prompt.
  | { type: 'promptSubmit'; value: string; locale?: Locale; now: number }
  | { type: 'promptCancel'; now: number }
  | { type: 'result'; ok: boolean; now: number }
  | { type: 'disconnected' };

export type Effect =
  /** `ok`: the line to show when the send succeeds (the result itself carries nothing the operator needs). */
  | { kind: 'send'; cmd: Command; ok?: { key: MessageKey; params: Record<string, string> } }
  | { kind: 'openList'; purpose: 'past' | 'overlay' }
  | { kind: 'message'; key: MessageKey; error: boolean };

export interface FlowContext {
  view: Pick<ViewModel, 'state' | 'batch' | 'defaults' | 'clockSynced' | 'summary' | 'email'>;
}

interface Step {
  state: FlowState;
  effects: Effect[];
}

/** Enter (run default) is ignored this long after the next expected slot changes, or turns enabled or disabled. */
const DEFAULT_GUARD_MS = 400;
/**
 * Charge is ignored this long after the state became IDLE or SUMMARY, so a stray second tap, or the Enter that confirmed
 * Drop, cannot start the next batch. Only Charge has it; the marks keep the 400 ms rule above.
 */
const CHARGE_GUARD_MS = 2000;
/** A second Enter confirms Drop or Abort no sooner than this after arming. */
const CONFIRM_MIN_MS = 400;
/** An armed Drop or Abort expires after this long. */
const CONFIRM_MAX_MS = 5000;

const MARKS = { tp: 'TP', dry: 'DRY_END', fc: 'FC', sc: 'SC' } as const;
const SLOTS: ReadonlySet<PillId> = new Set<PillId>(MARK_SLOTS);

export function initialFlow(): FlowState {
  return {
    mode: 'main',
    pills: [],
    defaultIndex: 0,
    defaultId: null,
    defaultChangedAt: Number.NEGATIVE_INFINITY,
    armed: null,
    inFlight: false,
    viewState: null,
    restAt: Number.NEGATIVE_INFINITY,
    prompt: null,
    error: null,
  };
}

/** The text cut to `max` characters, never leaving half of a surrogate pair at the end. */
export function clipText(text: string, max: number): string {
  const cut = text.slice(0, max);
  const last = cut.charCodeAt(cut.length - 1);
  // Do not leave half of a surrogate pair at the end.
  return cut.length === max && last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut;
}

function inKgRange(n: number | null): n is number {
  return n !== null && n >= BATCH_KG.min && n <= BATCH_KG.max;
}

function done(state: FlowState, ...effects: Effect[]): Step {
  return { state, effects };
}

function send(state: FlowState, cmd: Command, ok?: Extract<Effect, { kind: 'send' }>['ok']): Step {
  return done({ ...state, inFlight: true }, { kind: 'send', cmd, ...(ok ? { ok } : {}) });
}

function disarm(s: FlowState): FlowState {
  return { ...s, mode: s.mode === 'confirm' ? 'main' : s.mode, armed: null };
}

function openPrompt(s: FlowState, kind: PromptKind, values: string[] = [''], extra: { batchId?: string; openedAt?: number } = {}): Step {
  const prompt = { kind, field: 0, values, ...extra };
  return done({ ...s, mode: 'prompt', armed: null, error: null, prompt });
}

/** What the operator typed in the recipient field: cancel, a bad address, or the address to send to. */
export type Recipient = { kind: 'cancel' } | { kind: 'invalid' } | { kind: 'ok'; to: string };

/**
 * An empty field cancels: the Enter habit (Next batch, Enter, Enter) must never send a report to the last
 * customer. The default address is offered on Tab, which fills the field. The batch list's prompt uses this too.
 */
export function parseRecipient(typed: string): Recipient {
  const to = typed.trim();
  if (to === '') return { kind: 'cancel' };
  return isEmailAddress(to) ? { kind: 'ok', to } : { kind: 'invalid' };
}

/**
 * Back to main from a prompt. The Enter that closed it may be the first of a double tap, so the default guard restarts as
 * after a default change: the second Enter must not run the default pill (First Crack cannot be undone).
 */
function closePrompt(s: FlowState, now: number): FlowState {
  return { ...s, mode: 'main', prompt: null, error: null, defaultChangedAt: now };
}

function notSending(prompt: NonNullable<FlowState['prompt']>): NonNullable<FlowState['prompt']> {
  const { sending: _sending, ...rest } = prompt;
  return rest;
}

function noBatch(s: FlowState): Step {
  return done(s, { kind: 'message', key: 'flow.noBatch', error: true });
}

function mailMessage(s: FlowState, key: MessageKey, error: boolean): Step {
  return done(s, { kind: 'message', key, error });
}

/** The recipient prompt for the summary's batch. */
function openEmail(s: FlowState, now: number, ctx: FlowContext): Step {
  const { view } = ctx;
  if (!view.email.ready) return mailMessage(s, 'web.sum.mailNotSetup', true);
  if (view.state !== 'SUMMARY') return mailMessage(s, 'mail.openPast', false);
  const defaultTo = view.email.defaultTo ?? '';
  return view.summary ? openPrompt(s, 'email', [defaultTo], { batchId: view.summary.batchId, openedAt: now }) : noBatch(s);
}

/** Runs one pill. Used by digits, Enter and hotkeys; the daemon validates what it is sent. */
function activate(s: FlowState, id: PillId, now: number, ctx: FlowContext): Step {
  const { view } = ctx;
  switch (id) {
    case 'drop':
    case 'abort':
      return done({ ...s, mode: 'confirm', armed: { pill: id, at: now, batchId: view.batch?.id ?? null }, error: null });
    case 'start': {
      // One press: what is in the defaults goes. A second tap while the first is out is a stray.
      if (s.inFlight) return done(s);
      // In the first 2 s of a rest state the press is held, and said to be: the operator may well mean the next batch.
      if (now - s.restAt < CHARGE_GUARD_MS) return done(s, { kind: 'message', key: 'flow.chargeHeld', error: false });
      const { lot, weightKg, species } = view.defaults;
      // The only thing that stops a Charge: a weight that is not a number or is outside 0.1 to 100 kg. A blank name never does.
      if (!inKgRange(weightKg)) return done(s, { kind: 'message', key: 'prompt.invalidNumber', error: true });
      return send(s, { cmd: 'start_batch', lot: clipText(lot.trim(), LOT_MAX), weightKg, ...(species ? { species } : {}) });
    }
    case 'tp':
    case 'dry':
    case 'fc':
    case 'sc':
      return send(s, { cmd: 'mark', event: MARKS[id] });
    case 'overlay_set':
      return view.batch ? send(s, { cmd: 'set_overlay', batchId: view.batch.id }) : noBatch(s);
    case 'overlay_load':
      return done(s, { kind: 'openList', purpose: 'overlay' });
    case 'past':
      return done(s, { kind: 'openList', purpose: 'past' });
    case 'email':
      return openEmail(s, now, ctx);
  }
}

function onPills(s: FlowState, pills: Pill[], defaultIndex: number, now: number, ctx: FlowContext): Step {
  // The batch changed under an armed Drop or Abort (another client): it must not land on the new batch.
  if (s.armed && s.armed.batchId !== (ctx.view.batch?.id ?? null)) s = disarm(s);
  const defaultId = pills[defaultIndex]?.id ?? null;
  const wasEnabled = s.pills[s.defaultIndex]?.enabled ?? false;
  const isEnabled = pills[defaultIndex]?.enabled ?? false;
  if (defaultId !== s.defaultId || isEnabled !== wasEnabled) {
    return done({ ...s, pills, defaultIndex, defaultId, defaultChangedAt: now });
  }
  return done({ ...s, pills, defaultIndex });
}

function onIntent(s: FlowState, intent: Intent, now: number, ctx: FlowContext): Step {
  if (s.mode === 'confirm') return onConfirmIntent(s, intent, now, ctx);
  if (s.mode !== 'main') return done(s);

  switch (intent.kind) {
    case 'run': {
      const pill = s.pills[intent.index];
      return pill?.enabled ? activate(s, pill.id, now, ctx) : done(s);
    }
    case 'runDefault': {
      const pill = s.pills[s.defaultIndex];
      if (!pill?.enabled || s.inFlight || now - s.defaultChangedAt < DEFAULT_GUARD_MS) return done(s);
      return activate(s, pill.id, now, ctx);
    }
    case 'hotkey': {
      // A mark slot that is not enabled sends and opens nothing; the other buttons are not slots.
      if (SLOTS.has(intent.pill) && !s.pills.some((p) => p.id === intent.pill && p.enabled)) return done(s);
      return activate(s, intent.pill, now, ctx);
    }
    case 'cancel': {
      const cleared = { ...s, error: null };
      return ctx.view.state === 'SUMMARY' ? send(cleared, { cmd: 'dismiss_summary' }) : done(cleared);
    }
    case 'confirm':
    case 'none':
      return done(s);
  }
}

function onConfirmIntent(s: FlowState, intent: Intent, now: number, ctx: FlowContext): Step {
  if (intent.kind === 'cancel') return done({ ...disarm(s), error: null });
  if (intent.kind !== 'confirm' || !s.armed) return done(s);
  const age = now - s.armed.at;
  if (age < CONFIRM_MIN_MS) return done(s);
  const disarmed = disarm(s);
  if (age >= CONFIRM_MAX_MS || s.armed.batchId !== (ctx.view.batch?.id ?? null)) return done(disarmed);
  return send(disarmed, { cmd: s.armed.pill });
}

function onPromptSubmit(s: FlowState, rawValue: string, locale: Locale | undefined, now: number, ctx: FlowContext): Step {
  const prompt = s.prompt;
  if (!prompt) return done(s);
  // Phones auto-capitalise and add trailing spaces, so `X` and `x ` cancel too (the check only; other values are trimmed below).
  if (rawValue.trim().toLowerCase() === 'x') return done({ ...closePrompt(s, now), ...(prompt.sending ? { inFlight: false } : {}) });
  // A second Enter while the mail is out must not queue a second one.
  if (prompt.sending) return done(s);
  // The Enter that opened a recipient prompt may be the first of a double tap: a second one must not send to the default.
  if (prompt.openedAt !== undefined && now - prompt.openedAt < DEFAULT_GUARD_MS) return done(s);

  const value = rawValue.trim();
  const fail = (key: MessageKey): Step => done({ ...s, error: key });
  const finished = closePrompt(s, now);

  switch (prompt.kind) {
    case 'email': {
      const to = parseRecipient(value);
      if (to.kind === 'cancel') return done(finished);
      if (to.kind === 'invalid') return fail('mail.invalidAddress');
      // The prompt stays until the result: a refusal (rate limit, not set up) keeps the address to correct or retry.
      const waiting: FlowState = { ...s, error: null, prompt: { ...prompt, sending: true } };
      return prompt.batchId === undefined
        ? noBatch(finished)
        : send(waiting, { cmd: 'email', batchId: prompt.batchId, to: to.to, ...(locale && { locale }) }, { key: 'mail.queued', params: { to: to.to } });
    }
  }
}

/**
 * The pure UI flow: key intents, prompt submits and server signals in; the next UI mode and the commands to send out.
 *
 * Contract for the caller:
 * - `now` is passed in, never read, and must be monotonic (`performance.now()`), never `Date.now()`: a wall-clock step
 *   would defeat the 400 ms and 5 s guards.
 * - Every `send` effect must be answered by a `{ type: 'result' }` input, including rejected and failed sends. A missing
 *   result leaves `inFlight` set and Enter blocked (`disconnected` also releases it).
 * - Feed `pills` (and the matching `ctx.view`) before the `result` of the command that changed them, so the 400 ms default
 *   guard starts before the operator can press Enter again.
 * - An armed Drop or Abort expires only when a later input carrying `now` arrives; the caller should tick with
 *   `{ type: 'intent', intent: { kind: 'none' }, now }` so the confirm screen clears by itself.
 * - An armed Drop or Abort also disarms when `ctx.view.batch` is a different batch than the one it was armed on, at the
 *   next `pills` or confirm input.
 */
export function flowStep(s: FlowState, input: FlowInput, ctx: FlowContext): Step {
  const now = 'now' in input ? input.now : null;

  // The Charge guard starts when the state becomes IDLE or SUMMARY. The first state seen is where the screen began, not a change.
  if (now !== null && s.viewState !== ctx.view.state) {
    const rest = s.viewState !== null && (ctx.view.state === 'IDLE' || ctx.view.state === 'SUMMARY');
    s = { ...s, viewState: ctx.view.state, ...(rest ? { restAt: now } : {}) };
  }

  // An armed Drop or Abort older than 5 s disarms on the next input of any kind.
  if (s.armed && now !== null && now - s.armed.at >= CONFIRM_MAX_MS) {
    const wasConfirming = s.mode === 'confirm';
    s = disarm(s);
    // A confirm or cancel that arrives after expiry only disarms; it must not fall through to main-mode rules.
    if (wasConfirming && input.type === 'intent' && (input.intent.kind === 'confirm' || input.intent.kind === 'cancel')) {
      return done({ ...s, error: null });
    }
  }

  switch (input.type) {
    case 'pills':
      return onPills(s, input.pills, input.defaultIndex, input.now, ctx);
    case 'intent':
      return onIntent(s, input.intent, input.now, ctx);
    case 'promptSubmit':
      return onPromptSubmit(s, input.value, input.locale, input.now, ctx);
    case 'promptCancel':
      // A prompt cancelled while its command is still out: the answer must not hold Enter back, and shows only its message.
      return s.prompt ? done({ ...closePrompt(s, input.now), ...(s.prompt.sending ? { inFlight: false } : {}) }) : done(s);
    case 'result': {
      const released = { ...s, inFlight: false };
      if (!s.prompt?.sending) return done(released);
      if (!input.ok) return done({ ...released, prompt: notSending(s.prompt) });
      return done(closePrompt(released, input.now));
    }
    case 'disconnected':
      // Nothing sent before the drop will answer, so the in-flight lock is released with the armed state.
      return done({ ...disarm(s), inFlight: false, prompt: s.prompt && notSending(s.prompt) });
  }
}
