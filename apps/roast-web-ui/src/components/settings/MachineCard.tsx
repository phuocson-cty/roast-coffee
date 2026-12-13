import { useState } from 'react';
import { t } from '@roast/i18n';
import type { MachinesResult } from '@roast/protocol/browser';
import { SIMULATOR, SIM_PORT } from '../../settings/form';
import { SelectField, SetCard, TextField, errorOf, type CardProps } from './fields';

const OTHER = '__other';

export interface MachineCardProps extends CardProps {
  /** The machine profiles and serial ports roastd knows; null when the list could not be read (then both are typed). */
  machines: MachinesResult | null;
  /** The port saved in roastd, restored when a real profile is chosen again after the simulator. */
  savedPort: string;
}

/**
 * The roaster profile (a list plus "my roaster is not listed" with a typed id) and, for a real roaster, its serial port
 * (a list plus a typed path). The simulator has no port: it is not shown and `sim` is forced when saving.
 */
export function MachineCard({ locale, form, errors, onChange, machines, savedPort }: MachineCardProps) {
  const [typedProfile, setTypedProfile] = useState(false);
  const [typedPort, setTypedPort] = useState(false);
  const profiles = machines?.profiles ?? [];
  const ports = machines?.ports ?? [];
  const simulator = form.profile === SIMULATOR;

  const profileKnown = profiles.some((p) => p.id === form.profile);
  const profileTyping = machines === null || typedProfile || (!profileKnown && form.profile !== '');
  const profileOptions = [
    ...profiles.map((p) => ({ value: p.id, label: p.manufacturer ? `${p.name} · ${p.manufacturer}` : p.name })),
    { value: OTHER, label: t(locale, 'onb.notListed') },
  ];

  const portKnown = ports.some((p) => p.path === form.port);
  const portTyping = typedPort || ports.length === 0 || (!portKnown && form.port !== '' && form.port !== SIM_PORT);
  const portOptions = [
    { value: '', label: '—', disabled: true },
    ...ports.map((p) => ({ value: p.path, label: p.label && p.label !== p.path ? `${p.path} · ${p.label}` : p.path })),
    { value: OTHER, label: t(locale, 'onb.typePath') },
  ];

  const chooseProfile = (id: string): void => {
    if (id === OTHER) {
      setTypedProfile(true);
      onChange({ profile: '' });
      return;
    }
    setTypedProfile(false);
    // Off the simulator: its `sim` is not a port, so go back to the saved one (or empty, which asks for a port).
    if (id !== SIMULATOR && form.port === SIM_PORT) onChange({ profile: id, port: savedPort === SIM_PORT ? '' : savedPort });
    else onChange({ profile: id });
  };
  const choosePort = (path: string): void => {
    if (path === OTHER) {
      setTypedPort(true);
      onChange({ port: '' });
      return;
    }
    setTypedPort(false);
    onChange({ port: path });
  };

  return (
    <SetCard id="set-roaster" title={t(locale, 'web.set.section.roaster')}>
      {machines !== null && (
        <SelectField
          id="set-profile"
          label={t(locale, 'onb.step.roaster')}
          value={profileTyping ? OTHER : form.profile}
          onChange={chooseProfile}
          options={profileOptions}
          error={profileTyping ? undefined : errorOf(locale, errors, 'profile')}
        />
      )}
      {profileTyping && (
        <TextField
          id="set-profile-id"
          label={machines === null ? t(locale, 'onb.step.roaster') : t(locale, 'onb.notListed')}
          value={form.profile}
          onChange={(profile) => onChange({ profile: profile.trim() })}
          hint={t(locale, 'onb.notListedHint')}
          error={errorOf(locale, errors, 'profile')}
        />
      )}
      {!simulator && (
        <>
          {ports.length > 0 && (
            <SelectField
              id="set-port"
              label={t(locale, 'onb.step.port')}
              value={portTyping ? OTHER : form.port}
              onChange={choosePort}
              options={portOptions}
              error={portTyping ? undefined : errorOf(locale, errors, 'port')}
            />
          )}
          {portTyping && (
            <TextField
              id="set-port-path"
              label={ports.length > 0 ? t(locale, 'onb.typePath') : t(locale, 'onb.f.portPath')}
              value={form.port === SIM_PORT ? '' : form.port}
              onChange={(port) => onChange({ port: port.trim() })}
              hint={ports.length === 0 && machines !== null ? t(locale, 'onb.noPorts') : undefined}
              error={errorOf(locale, errors, 'port')}
              numeric
            />
          )}
        </>
      )}
    </SetCard>
  );
}
