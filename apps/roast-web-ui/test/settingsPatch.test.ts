import { describe, expect, test } from 'vitest';
import type { PublicSettings, SettingsPatch } from '@roast/protocol/browser';
import { formFromSettings, type SettingsForm } from '../src/settings/form';
import { buildPatch } from '../src/settings/patch';
import { bareRoastery, configured, fresh, gmail, withoutSmtp } from './settingsFixtures';

/** The patch for `over` typed into the form of `original`. */
function patchOf(original: PublicSettings, over: Partial<SettingsForm>): SettingsPatch {
  const r = buildPatch(original, { ...formFromSettings(original), ...over });
  if (!('patch' in r)) throw new Error(`unexpected error ${r.error} ${r.key}`);
  return r.patch;
}
const errorOf = (original: PublicSettings, over: Partial<SettingsForm>) => buildPatch(original, { ...formFromSettings(original), ...over });

describe('an untouched form', () => {
  test.each([
    ['configured with e-mail', configured()],
    ['configured without e-mail', withoutSmtp()],
    ['a roastery with only name and prefix', bareRoastery()],
    ['Gmail', gmail()],
  ])('gives an empty patch: %s', (_name, s) => {
    expect(buildPatch(s, formFromSettings(s))).toEqual({ patch: {} });
  });

  test('the simulator gives an empty patch too', () => {
    const s: PublicSettings = { ...configured(), machine: { profile: 'simulator', port: 'sim' } };
    expect(buildPatch(s, formFromSettings(s))).toEqual({ patch: {} });
  });

  test('a decimal setting round-trips', () => {
    const s = configured();
    s.batch.defaultWeightKg = 12.5;
    s.batch.tpRiseC = 0.3;
    expect(buildPatch(s, formFromSettings(s))).toEqual({ patch: {} });
  });
});

describe('only changed fields are sent', () => {
  test('the weight with a decimal comma', () => {
    expect(patchOf(configured(), { defaultWeightKg: '12,5' })).toEqual({ batch: { defaultWeightKg: 12.5 } });
  });

  test('the language', () => {
    expect(patchOf(configured(), { locale: 'en' })).toEqual({ locale: 'en' });
  });

  test('the first crack temperature, set and emptied', () => {
    expect(patchOf(configured(), { firstCrackC: '195,5' })).toEqual({ batch: { firstCrackC: 195.5 } });
    const set = configured();
    set.batch.firstCrackC = 195;
    expect(patchOf(set, { firstCrackC: '' })).toEqual({ batch: { firstCrackC: null } });
    expect(patchOf(set, { firstCrackC: '195,0' })).toEqual({});
    expect(errorOf(set, { firstCrackC: '20' })).toEqual({ error: 'firstCrackC', key: 'web.set.firstCrackRange' });
  });

  test('each batch threshold on its own', () => {
    expect(patchOf(configured(), { dryEndC: '160' })).toEqual({ batch: { dryEndC: 160 } });
    expect(patchOf(configured(), { rorWindowSec: '45' })).toEqual({ batch: { rorWindowSec: 45 } });
    expect(patchOf(configured(), { tpRiseC: '1,5' })).toEqual({ batch: { tpRiseC: 1.5 } });
    expect(patchOf(configured(), { tpConsecutive: '8' })).toEqual({ batch: { tpConsecutive: 8 } });
  });

  test('roastery fields are trimmed and the prefix raised to upper case', () => {
    expect(patchOf(configured(), { name: '  Cà Phê Mới  ', prefix: 'cm1' })).toEqual({ roastery: { name: 'Cà Phê Mới', prefix: 'CM1' } });
  });

  test('an address or contact that is cleared is sent empty', () => {
    expect(patchOf(configured(), { address: '', contact: '' })).toEqual({ roastery: { address: '', contact: '' } });
  });

  test('a roastery with no address, contact or logo gets them without touching name', () => {
    expect(patchOf(bareRoastery(), { address: '1 Hà Nội', logo: 'logo.png' })).toEqual({
      roastery: { address: '1 Hà Nội', logo: 'logo.png' },
    });
  });

  test('a cleared logo is not sent, roastd cannot unset it', () => {
    expect(patchOf(configured(), { logo: '' })).toEqual({});
  });

  test('the first roastery sends name and prefix', () => {
    expect(patchOf(fresh(), { name: 'Phước Sơn', prefix: 'PS' })).toEqual({ roastery: { name: 'Phước Sơn', prefix: 'PS' } });
  });
});

describe('the roaster', () => {
  test('a real profile and its port', () => {
    expect(patchOf(configured(), { profile: 'other-roaster', port: '/dev/ttyUSB1' })).toEqual({
      machine: { profile: 'other-roaster', port: '/dev/ttyUSB1' },
    });
  });

  test('only the port', () => {
    expect(patchOf(configured(), { port: '/dev/ttyUSB1' })).toEqual({ machine: { port: '/dev/ttyUSB1' } });
  });

  test('the simulator forces port sim whatever the port field holds', () => {
    expect(patchOf(configured(), { profile: 'simulator' })).toEqual({ machine: { profile: 'simulator', port: 'sim' } });
    expect(patchOf(configured(), { profile: 'simulator', port: '/dev/ttyUSB0' })).toEqual({
      machine: { profile: 'simulator', port: 'sim' },
    });
    expect(patchOf(configured(), { profile: 'simulator', port: '' })).toEqual({ machine: { profile: 'simulator', port: 'sim' } });
  });

  test('leaving a real roaster for the simulator and back keeps a real port to type', () => {
    const sim: PublicSettings = { ...configured(), machine: { profile: 'simulator', port: 'sim' } };
    expect(patchOf(sim, { profile: 'hottop-kn8828', port: '/dev/ttyUSB0' })).toEqual({
      machine: { profile: 'hottop-kn8828', port: '/dev/ttyUSB0' },
    });
  });
});

describe('e-mail', () => {
  test('unticking e-mail removes the block and sends no password', () => {
    expect(patchOf(configured(), { emailEnabled: false })).toEqual({ smtp: null });
    expect(patchOf(configured(), { emailEnabled: false, password: 'typed' })).toEqual({ smtp: null });
  });

  test('e-mail that was off stays off with nothing sent', () => {
    expect(patchOf(withoutSmtp(), { emailEnabled: false, smtpHost: 'ignored' })).toEqual({});
  });

  test('switching e-mail on with no password is refused', () => {
    expect(errorOf(withoutSmtp(), { emailEnabled: true, smtpHost: 'smtp.example.com', smtpPort: '587', from: 'lan@example.com' })).toEqual({
      error: 'password',
      key: 'onb.passwordRequired',
    });
  });

  test('a blank-only password counts as empty', () => {
    expect(
      errorOf(withoutSmtp(), { emailEnabled: true, smtpHost: 'smtp.example.com', smtpPort: '587', from: 'lan@example.com', password: '   ' }),
    ).toEqual({ error: 'password', key: 'onb.passwordRequired' });
  });

  test('switching e-mail on sends the whole block and the password', () => {
    expect(
      patchOf(withoutSmtp(), {
        emailEnabled: true,
        smtpHost: ' smtp.example.com ',
        smtpPort: '587',
        smtpSecure: false,
        smtpUser: 'lan',
        from: 'lan@example.com',
        defaultTo: '',
        password: 'p w',
      }),
    ).toEqual({
      smtp: { host: 'smtp.example.com', port: 587, secure: false, user: 'lan', from: 'lan@example.com' },
      smtpPassword: 'p w',
    });
  });

  test('the Gmail preset drops every space of the app password', () => {
    expect(
      patchOf(withoutSmtp(), {
        emailEnabled: true,
        smtpHost: 'smtp.gmail.com',
        smtpPort: '465',
        smtpSecure: true,
        smtpUser: 'lan@gmail.com',
        from: 'lan@gmail.com',
        defaultTo: 'office@example.com',
        password: 'abcd efgh ijkl mnop',
      }),
    ).toEqual({
      smtp: { host: 'smtp.gmail.com', port: 465, secure: true, user: 'lan@gmail.com', from: 'lan@gmail.com', defaultTo: 'office@example.com' },
      smtpPassword: 'abcdefghijklmnop',
    });
  });

  test('another server gets the password exactly as typed', () => {
    const r = patchOf(configured(), { smtpHost: 'mail.example.com', password: ' a b ' });
    expect(r.smtpPassword).toBe(' a b ');
  });

  test('changing only from keeps the saved password and sends no smtpPassword', () => {
    const r = patchOf(configured(), { from: 'new@example.com' });
    expect(r).toEqual({ smtp: { from: 'new@example.com' } });
    expect('smtpPassword' in r).toBe(false);
  });

  test('changing the default recipient or secure to true keeps the saved password', () => {
    expect(patchOf(configured(), { defaultTo: 'boss@example.com' })).toEqual({ smtp: { defaultTo: 'boss@example.com' } });
    expect(patchOf(configured(), { smtpSecure: true })).toEqual({ smtp: { secure: true } });
  });

  test('a cleared default recipient is not sent, roastd cannot unset it', () => {
    expect(patchOf(configured(), { defaultTo: '' })).toEqual({});
  });

  test('a new host, port or user needs the password again', () => {
    for (const over of [{ smtpHost: 'mail.example.com' }, { smtpPort: '2525' }, { smtpUser: 'other' }]) {
      expect(errorOf(configured(), over), JSON.stringify(over)).toEqual({ error: 'password', key: 'onb.passwordRequired' });
    }
  });

  test('turning TLS off needs the password again', () => {
    expect(errorOf(gmail(), { smtpSecure: false })).toEqual({ error: 'password', key: 'onb.passwordRequired' });
  });

  test('a new host with the password sends both', () => {
    expect(patchOf(configured(), { smtpHost: 'mail.example.com', password: 'secret' })).toEqual({
      smtp: { host: 'mail.example.com' },
      smtpPassword: 'secret',
    });
  });

  test('a mail block with no saved password needs one for any change', () => {
    const s: PublicSettings = { ...configured(), smtpPasswordSet: false };
    expect(errorOf(s, { from: 'new@example.com' })).toEqual({ error: 'password', key: 'onb.passwordRequired' });
    expect(patchOf(s, { from: 'new@example.com', password: 'secret' })).toEqual({
      smtp: { from: 'new@example.com' },
      smtpPassword: 'secret',
    });
  });

  test('a new password alone is sent without an smtp block', () => {
    expect(patchOf(configured(), { password: 'fresh' })).toEqual({ smtpPassword: 'fresh' });
  });

  test('an untouched password field never clears the saved password', () => {
    const r = patchOf(configured(), { defaultWeightKg: '14' });
    expect(r).toEqual({ batch: { defaultWeightKg: 14 } });
    expect('smtpPassword' in r).toBe(false);
  });
});

describe('validation comes first', () => {
  test('the first bad field is reported, in form order', () => {
    expect(errorOf(configured(), { name: '', defaultWeightKg: '0' })).toEqual({ error: 'name', key: 'onb.nameRequired' });
    expect(errorOf(configured(), { dryEndC: '10' })).toEqual({ error: 'dryEndC', key: 'onb.dryEndRange' });
    expect(errorOf(configured(), { tpRiseC: '20' })).toEqual({ error: 'tpRiseC', key: 'web.set.tpRiseRange' });
  });

  test('a bad mail field is reported before the password', () => {
    expect(errorOf(withoutSmtp(), { emailEnabled: true, smtpHost: '' })).toEqual({ error: 'smtpHost', key: 'onb.hostRequired' });
  });

  test('unticked e-mail does not validate its fields', () => {
    expect(patchOf(configured(), { emailEnabled: false, smtpPort: 'nope', from: 'bad' })).toEqual({ smtp: null });
  });
});

describe('only the fields that are sent can block a save', () => {
  const storedBadTo = (): PublicSettings => {
    const s = configured();
    s.smtp = { ...s.smtp!, defaultTo: 'a@b.vn, c@d.vn' };
    return s;
  };
  const storedBadFrom = (): PublicSettings => {
    const s = configured();
    s.smtp = { ...s.smtp!, from: 'Lan <lan@example.com>' };
    return s;
  };

  test('a stored default recipient that is not one address does not block a weight change', () => {
    expect(patchOf(storedBadTo(), { defaultWeightKg: '14' })).toEqual({ batch: { defaultWeightKg: 14 } });
    expect(buildPatch(storedBadTo(), formFromSettings(storedBadTo()))).toEqual({ patch: {} });
  });

  test('a stored display-name from does not block a weight change', () => {
    expect(patchOf(storedBadFrom(), { defaultWeightKg: '14' })).toEqual({ batch: { defaultWeightKg: 14 } });
    expect(buildPatch(storedBadFrom(), formFromSettings(storedBadFrom()))).toEqual({ patch: {} });
  });

  test('a stored bad default recipient does not block a change of another mail field', () => {
    expect(patchOf(storedBadTo(), { smtpHost: 'mail.example.com', password: 'secret' })).toEqual({
      smtp: { host: 'mail.example.com' },
      smtpPassword: 'secret',
    });
  });

  test('from is checked whenever an smtp block is sent, roastd re-checks it', () => {
    expect(errorOf(storedBadFrom(), { smtpHost: 'mail.example.com', password: 'secret' })).toEqual({ error: 'from', key: 'onb.err.email' });
    expect(errorOf(storedBadFrom(), { defaultTo: 'boss@example.com' })).toEqual({ error: 'from', key: 'onb.err.email' });
  });

  test('fixing a bad from is allowed', () => {
    expect(patchOf(storedBadFrom(), { from: 'lan@example.com' })).toEqual({ smtp: { from: 'lan@example.com' } });
  });

  test('a field changed to an invalid value is still refused', () => {
    expect(errorOf(storedBadTo(), { defaultTo: 'x y' })).toEqual({ error: 'defaultTo', key: 'onb.err.email' });
    expect(errorOf(configured(), { defaultWeightKg: '0' })).toEqual({ error: 'defaultWeightKg', key: 'onb.weightRange' });
  });

  test('a roastery typed for the first time needs both name and prefix', () => {
    expect(errorOf(fresh(), { name: 'Phước Sơn' })).toEqual({ error: 'prefix', key: 'onb.prefixInvalid' });
  });

  test('switching to a real profile needs a real port even if the port field did not change', () => {
    expect(errorOf(fresh(), { profile: 'hottop-kn8828' })).toEqual({ error: 'port', key: 'onb.portRequired' });
  });

  test('a fresh settings object saved untouched is an empty patch', () => {
    expect(buildPatch(fresh(), formFromSettings(fresh()))).toEqual({ patch: {} });
  });
});

describe('spaces around values', () => {
  test('a stored value with surrounding spaces is an empty patch when untouched', () => {
    const s = configured();
    s.roastery = { name: ' Phước Sơn ', prefix: 'PS', address: ' 12 Lê Lợi ', contact: '0901 ' };
    s.smtp = { ...s.smtp!, host: ' smtp.example.com ', user: ' lan ' };
    expect(buildPatch(s, formFromSettings(s))).toEqual({ patch: {} });
  });

  test('numbers with spaces are parsed', () => {
    expect(patchOf(configured(), { defaultWeightKg: ' 12,5 ' })).toEqual({ batch: { defaultWeightKg: 12.5 } });
  });

  test('turning TLS off with the password supplied sends secure false and the password', () => {
    expect(patchOf(gmail(), { smtpSecure: false, password: 'abcd efgh' })).toEqual({
      smtp: { secure: false },
      smtpPassword: 'abcdefgh',
    });
  });
});

describe('the manager address', () => {
  const withManager = () => {
    const s = configured();
    return { ...s, smtp: { ...s.smtp!, managerTo: 'boss@example.com' } };
  };

  test('is sent when typed, with no password', () => {
    const original = configured();
    const form = { ...formFromSettings(original), managerTo: ' boss@example.com ' };
    expect(buildPatch(original, form)).toEqual({ patch: { smtp: { managerTo: 'boss@example.com' } } });
  });

  test('can be cleared, which turns the automatic report off', () => {
    const original = withManager();
    const form = { ...formFromSettings(original), managerTo: '' };
    expect(buildPatch(original, form)).toEqual({ patch: { smtp: { managerTo: '' } } });
  });

  test('untouched it is not sent, and a bad one blocks the save', () => {
    const original = withManager();
    expect(buildPatch(original, formFromSettings(original))).toEqual({ patch: {} });
    expect(buildPatch(original, { ...formFromSettings(original), managerTo: 'nope' })).toEqual({ error: 'managerTo', key: 'onb.err.email' });
  });
});
