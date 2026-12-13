import { planEdit, type BatchFieldsDraft, type BatchFieldsValue } from './batchEdit';
export { weightDirty } from './weightInput';

/** The form holds something Save would send, or something it would refuse: typing that is lost if the form goes away. */
export function fieldsDirty(draft: BatchFieldsDraft, opened: BatchFieldsValue): boolean {
  return planEdit('', draft, opened).kind !== 'unchanged';
}

/**
 * Whether taking a form off the screen loses typing the operator should be told about. Not while a save is out (its answer
 * tells), and not when the operator closed the form (`closed`: Cancel, Esc, the Edit button, or a save that worked).
 */
export function warnsOnDiscard(form: { dirty: boolean; saving: boolean; closed?: boolean }): boolean {
  return form.dirty && !form.saving && !form.closed;
}
