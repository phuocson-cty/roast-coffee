import { describe, expect, test } from 'vitest';
import { formFromSettings, validateForm, type SettingsForm } from '../src/settings/form';
import { configured, fresh, withoutSmtp } from './settingsFixtures';

const good = (): SettingsForm => formFromSettings(configured());
const errors = (over: Partial<SettingsForm>) => validateForm({ ...good(), ...over });

describe('formFromSettings', () => {
  test('every value is text, numbers with a point, the password empty', () => {
    expect(formFromSettings(configured())).toEqual({
      locale: 'vi',
      name: 'Phước Sơn Coffee',
      prefix: 'PS',
      address: '12 Lê Lợi, Đà Lạt',
      contact: '0901 234 567',
      logo: '~/.config/roastd/logo.png',
      profile: 'hottop-kn8828',
      port: '/dev/ttyUSB0',
      defaultWeightKg: '15',
      dryEndC: '150',
      firstCrackC: '',
      rorWindowSec: '30',
      tpRiseC: '1',
      tpConsecutive: '5',
      emailEnabled: true,
      smtpHost: 'smtp.example.com',
      smtpPort: '587',
      smtpSecure: false,
      smtpUser: 'lan',
      from: 'lan@example.com',
      defaultTo: 'office@example.com',
      managerTo: '',
      password: '',
    });
  });

  test('a decimal keeps its point', () => {
    const s = configured();
    s.batch.defaultWeightKg = 12.5;
    s.batch.tpRiseC = 0.5;
    const f = formFromSettings(s);
    expect(f.defaultWeightKg).toBe('12.5');
    expect(f.tpRiseC).toBe('0.5');
  });

  test('no roastery and no smtp give empty fields and e-mail off', () => {
    const f = formFromSettings(fresh());
    expect(f).toMatchObject({
      name: '',
      prefix: '',
      address: '',
      contact: '',
      logo: '',
      profile: 'simulator',
      port: 'sim',
      emailEnabled: false,
      smtpHost: '',
      smtpPort: '',
      smtpSecure: false,
      smtpUser: '',
      from: '',
      defaultTo: '',
      password: '',
    });
  });

  test('the saved password never reaches the form', () => {
    expect(formFromSettings(configured()).password).toBe('');
  });
});

describe('validateForm profile', () => {
  test('an empty profile (the typed one not entered yet) asks for the profile id', () => {
    expect(errors({ profile: '' }).profile).toBe('web.set.profileRequired');
    expect(errors({ profile: '  ' }).profile).toBe('web.set.profileRequired');
  });
  test('a typed profile id is accepted here, roastd decides whether it is known', () => {
    expect(errors({ profile: 'my-roaster' }).profile).toBeUndefined();
  });
});

describe('validateForm', () => {
  test('a form made from configured settings has no error', () => {
    expect(validateForm(good())).toEqual({});
    expect(validateForm(formFromSettings(withoutSmtp()))).toEqual({});
  });

  test('the name is required', () => {
    expect(errors({ name: '' }).name).toBe('onb.nameRequired');
    expect(errors({ name: '   ' }).name).toBe('onb.nameRequired');
  });

  test('the prefix is 1 to 8 of A-Z or 0-9', () => {
    expect(errors({ prefix: 'PS' }).prefix).toBeUndefined();
    expect(errors({ prefix: 'ABCD1234' }).prefix).toBeUndefined();
    expect(errors({ prefix: 'ps' }).prefix).toBeUndefined(); // raised to upper case when saved
    expect(errors({ prefix: '' }).prefix).toBe('onb.prefixInvalid');
    expect(errors({ prefix: 'ABCD12345' }).prefix).toBe('onb.prefixInvalid');
    expect(errors({ prefix: 'P-S' }).prefix).toBe('onb.prefixInvalid');
    expect(errors({ prefix: 'P S' }).prefix).toBe('onb.prefixInvalid');
  });

  test('the weight is 0.1 to 100 with a comma or a point', () => {
    expect(errors({ defaultWeightKg: '0.1' }).defaultWeightKg).toBeUndefined();
    expect(errors({ defaultWeightKg: '0,1' }).defaultWeightKg).toBeUndefined();
    expect(errors({ defaultWeightKg: '100' }).defaultWeightKg).toBeUndefined();
    expect(errors({ defaultWeightKg: '12,5' }).defaultWeightKg).toBeUndefined();
    expect(errors({ defaultWeightKg: '0.09' }).defaultWeightKg).toBe('onb.weightRange');
    expect(errors({ defaultWeightKg: '0,05' }).defaultWeightKg).toBe('onb.weightRange');
    expect(errors({ defaultWeightKg: '100.1' }).defaultWeightKg).toBe('onb.weightRange');
    expect(errors({ defaultWeightKg: '' }).defaultWeightKg).toBe('onb.weightRange');
    expect(errors({ defaultWeightKg: 'abc' }).defaultWeightKg).toBe('onb.weightRange');
    expect(errors({ defaultWeightKg: '-5' }).defaultWeightKg).toBe('onb.weightRange');
  });

  test('Dry End is 50 to 300', () => {
    expect(errors({ dryEndC: '50' }).dryEndC).toBeUndefined();
    expect(errors({ dryEndC: '300' }).dryEndC).toBeUndefined();
    expect(errors({ dryEndC: '49' }).dryEndC).toBe('onb.dryEndRange');
    expect(errors({ dryEndC: '301' }).dryEndC).toBe('onb.dryEndRange');
    expect(errors({ dryEndC: '' }).dryEndC).toBe('onb.dryEndRange');
  });

  test('the RoR window is a whole number from 5 to 120', () => {
    expect(errors({ rorWindowSec: '5' }).rorWindowSec).toBeUndefined();
    expect(errors({ rorWindowSec: '120' }).rorWindowSec).toBeUndefined();
    expect(errors({ rorWindowSec: '4' }).rorWindowSec).toBe('onb.rorRange');
    expect(errors({ rorWindowSec: '121' }).rorWindowSec).toBe('onb.rorRange');
    expect(errors({ rorWindowSec: '30.5' }).rorWindowSec).toBe('onb.rorRange');
    expect(errors({ rorWindowSec: '30,5' }).rorWindowSec).toBe('onb.rorRange');
  });

  test('the turning-point rise is 0.1 to 10', () => {
    expect(errors({ tpRiseC: '0.1' }).tpRiseC).toBeUndefined();
    expect(errors({ tpRiseC: '10' }).tpRiseC).toBeUndefined();
    expect(errors({ tpRiseC: '1,5' }).tpRiseC).toBeUndefined();
    expect(errors({ tpRiseC: '0.09' }).tpRiseC).toBe('web.set.tpRiseRange');
    expect(errors({ tpRiseC: '10.1' }).tpRiseC).toBe('web.set.tpRiseRange');
    expect(errors({ tpRiseC: '' }).tpRiseC).toBe('web.set.tpRiseRange');
  });

  test('the turning-point count is a whole number from 1 to 30', () => {
    expect(errors({ tpConsecutive: '1' }).tpConsecutive).toBeUndefined();
    expect(errors({ tpConsecutive: '30' }).tpConsecutive).toBeUndefined();
    expect(errors({ tpConsecutive: '0' }).tpConsecutive).toBe('web.set.tpConsecutiveRange');
    expect(errors({ tpConsecutive: '31' }).tpConsecutive).toBe('web.set.tpConsecutiveRange');
    expect(errors({ tpConsecutive: '2.5' }).tpConsecutive).toBe('web.set.tpConsecutiveRange');
  });

  test('a real roaster needs a port, the simulator does not', () => {
    expect(errors({ port: '' }).port).toBe('onb.portRequired');
    expect(errors({ port: '  ' }).port).toBe('onb.portRequired');
    expect(errors({ port: 'sim' }).port).toBe('onb.portRequired'); // sim belongs to the simulator
    expect(errors({ profile: 'simulator', port: '' }).port).toBeUndefined();
  });

  test('the mail fields are checked only when e-mail is on', () => {
    const off = { emailEnabled: false, smtpHost: '', smtpPort: 'x', from: 'not an address', defaultTo: 'also bad' };
    expect(errors(off)).toEqual({});
    expect(errors({ ...off, emailEnabled: true })).toEqual({
      smtpHost: 'onb.hostRequired',
      smtpPort: 'onb.smtpPortInvalid',
      from: 'onb.err.email',
      defaultTo: 'onb.err.email',
    });
  });

  test('the SMTP port is a whole number from 1 to 65535', () => {
    expect(errors({ smtpPort: '1' }).smtpPort).toBeUndefined();
    expect(errors({ smtpPort: '65535' }).smtpPort).toBeUndefined();
    expect(errors({ smtpPort: '0' }).smtpPort).toBe('onb.smtpPortInvalid');
    expect(errors({ smtpPort: '65536' }).smtpPort).toBe('onb.smtpPortInvalid');
    expect(errors({ smtpPort: '587.5' }).smtpPort).toBe('onb.smtpPortInvalid');
    expect(errors({ smtpPort: '' }).smtpPort).toBe('onb.smtpPortInvalid');
  });

  test('from is one bare address, the default recipient may be empty', () => {
    expect(errors({ from: 'Lan <lan@example.com>' }).from).toBe('onb.err.email');
    expect(errors({ from: '' }).from).toBe('onb.fromRequired');
    expect(errors({ defaultTo: '' }).defaultTo).toBeUndefined();
    expect(errors({ defaultTo: 'office@example.com' }).defaultTo).toBeUndefined();
    expect(errors({ defaultTo: 'a@b.vn, c@d.vn' }).defaultTo).toBe('onb.err.email');
  });
});
