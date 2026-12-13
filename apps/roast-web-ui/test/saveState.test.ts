import { describe, expect, test } from 'vitest';
import { formFromSettings } from '../src/settings/form';
import { formDirty, mailDirty, mergeAfterSave, saveState, shouldAdopt } from '../src/settings/saveState';
import { configured, fresh } from './settingsFixtures';

describe('formDirty', () => {
  test('a form made from the settings is clean', () => {
    const s = configured();
    expect(formDirty(s, formFromSettings(s))).toBe(false);
  });
  test('any edited field makes it dirty', () => {
    const s = configured();
    expect(formDirty(s, { ...formFromSettings(s), dryEndC: '160' })).toBe(true);
  });
  test('a typed password makes it dirty', () => {
    const s = configured();
    expect(formDirty(s, { ...formFromSettings(s), password: 'x' })).toBe(true);
  });
});

describe('saveState', () => {
  test('an untouched form has nothing to save', () => {
    const s = configured();
    expect(saveState(s, formFromSettings(s))).toEqual({ kind: 'clean' });
  });
  test('a changed weight is ready with only that field', () => {
    const s = configured();
    const r = saveState(s, { ...formFromSettings(s), defaultWeightKg: '12,5' });
    expect(r).toEqual({ kind: 'ready', patch: { batch: { defaultWeightKg: 12.5 } } });
  });
  test('a bad value is blocked and names the field', () => {
    const s = configured();
    const r = saveState(s, { ...formFromSettings(s), defaultWeightKg: '0' });
    expect(r).toEqual({ kind: 'blocked', error: 'defaultWeightKg', key: 'onb.weightRange' });
  });
  test('after a reset nothing saves until the roastery name and prefix are entered', () => {
    const s = fresh();
    const base = formFromSettings(s);
    expect(saveState(s, { ...base, defaultWeightKg: '12' })).toMatchObject({ kind: 'blocked', error: 'name', key: 'onb.nameRequired' });
    expect(saveState(s, { ...base, name: 'Lan', defaultWeightKg: '12' })).toMatchObject({ kind: 'blocked', error: 'prefix' });
    const ok = saveState(s, { ...base, name: 'Lan', prefix: 'LAN' });
    expect(ok).toEqual({ kind: 'ready', patch: { roastery: { name: 'Lan', prefix: 'LAN' } } });
  });
  test('a fresh untouched form is blocked on the name, not clean, so the screen can say why', () => {
    const s = fresh();
    expect(saveState(s, formFromSettings(s))).toMatchObject({ kind: 'blocked', error: 'name' });
  });
  test('a mail change that needs the password asks for it', () => {
    const s = configured();
    const r = saveState(s, { ...formFromSettings(s), smtpHost: 'smtp.other.com' });
    expect(r).toEqual({ kind: 'blocked', error: 'password', key: 'onb.passwordRequired' });
  });
});

describe('shouldAdopt (a new settings object arrives)', () => {
  test('a clean form takes settings that changed elsewhere (judged against the settings it was made from)', () => {
    const s1 = configured();
    expect(shouldAdopt('load', s1, formFromSettings(s1))).toBe(true);
  });
  test('an edited form keeps its edits when a reload arrives', () => {
    const s1 = configured();
    expect(shouldAdopt('load', s1, { ...formFromSettings(s1), dryEndC: '160' })).toBe(false);
  });
  test('what a save or reset stored always replaces the form', () => {
    const s1 = configured();
    expect(shouldAdopt('write', s1, { ...formFromSettings(s1), dryEndC: '160' })).toBe(true);
  });
  test('nothing loaded yet always adopts', () => {
    expect(shouldAdopt('load', null, null)).toBe(true);
    expect(shouldAdopt('load', null, formFromSettings(configured()))).toBe(true);
  });
});

describe('mergeAfterSave (the answer of a save arrives)', () => {
  const sent = () => ({ ...formFromSettings(configured()), defaultWeightKg: '12' });
  const fresh = () => ({ ...formFromSettings(configured()), defaultWeightKg: '12', dryEndC: '151' });
  test('with no edit since the save started the form is exactly what was stored', () => {
    expect(mergeAfterSave(fresh(), sent(), sent())).toEqual(fresh());
  });
  test('an edit made after the save started is kept, every other field comes from the answer', () => {
    const typed = { ...sent(), rorWindowSec: '40', password: 'abc' };
    const out = mergeAfterSave(fresh(), sent(), typed);
    expect(out.rorWindowSec).toBe('40');
    expect(out.password).toBe('abc');
    expect(out.defaultWeightKg).toBe('12');
    expect(out.dryEndC).toBe('151');
  });
  test('a field typed over keeps the typed text, an untouched one takes the stored value', () => {
    const typed = { ...sent(), dryEndC: '160' };
    expect(mergeAfterSave(fresh(), sent(), typed).dryEndC).toBe('160');
    expect(mergeAfterSave(fresh(), sent(), sent()).dryEndC).toBe('151');
  });
});

describe('mailDirty', () => {
  test('a form made from the settings has no mail change', () => {
    const s = configured();
    expect(mailDirty(s, formFromSettings(s))).toBe(false);
  });
  test('a mail field, the switch or a typed password counts', () => {
    const s = configured();
    const base = formFromSettings(s);
    expect(mailDirty(s, { ...base, smtpHost: 'x.example.com' })).toBe(true);
    expect(mailDirty(s, { ...base, emailEnabled: false })).toBe(true);
    expect(mailDirty(s, { ...base, password: 'p' })).toBe(true);
  });
  test('other sections do not count', () => {
    const s = configured();
    expect(mailDirty(s, { ...formFromSettings(s), defaultWeightKg: '9' })).toBe(false);
  });
});
