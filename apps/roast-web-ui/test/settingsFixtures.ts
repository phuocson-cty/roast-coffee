import type { PublicSettings } from '@roast/protocol/browser';

/** A configured roastd: a real roaster, a roastery with every optional field, e-mail with a saved password. */
export function configured(): PublicSettings {
  return {
    locale: 'vi',
    roastery: {
      name: 'Phước Sơn Coffee',
      prefix: 'PS',
      address: '12 Lê Lợi, Đà Lạt',
      contact: '0901 234 567',
      logo: '~/.config/roastd/logo.png',
    },
    machine: { profile: 'hottop-kn8828', port: '/dev/ttyUSB0' },
    batch: { defaultWeightKg: 15, dryEndC: 150, rorWindowSec: 30, tpRiseC: 1, tpConsecutive: 5 },
    smtp: { host: 'smtp.example.com', port: 587, secure: false, user: 'lan', from: 'lan@example.com', defaultTo: 'office@example.com' },
    smtpPasswordSet: true,
  };
}

/** The same, with no e-mail. */
export function withoutSmtp(): PublicSettings {
  return { ...configured(), smtp: null, smtpPasswordSet: false };
}

/** A roastery that has only the two required fields. */
export function bareRoastery(): PublicSettings {
  return { ...configured(), roastery: { name: 'Phước Sơn Coffee', prefix: 'PS' } };
}

/** What roastd reports before setup: no roastery, the simulator, no e-mail. */
export function fresh(): PublicSettings {
  return {
    locale: 'vi',
    roastery: null,
    machine: { profile: 'simulator', port: 'sim' },
    batch: { defaultWeightKg: 15, dryEndC: 150, rorWindowSec: 30, tpRiseC: 1, tpConsecutive: 5 },
    smtp: null,
    smtpPasswordSet: false,
  };
}

/** The same configured settings, e-mail on Gmail. */
export function gmail(): PublicSettings {
  return {
    ...configured(),
    smtp: { host: 'smtp.gmail.com', port: 465, secure: true, user: 'lan@gmail.com', from: 'lan@gmail.com' },
  };
}
