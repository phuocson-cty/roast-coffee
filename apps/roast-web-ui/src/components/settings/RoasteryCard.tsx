import { t } from '@roast/i18n';
import { suggestPrefix } from '../../settings/prefix';
import { SetCard, TextField, errorOf, type CardProps } from './fields';

export interface RoasteryCardProps extends CardProps {
  /** The logo saved in roastd, or null: roastd cannot clear one, so a saved logo gets a note and an empty field does nothing. */
  savedLogo: string | null;
}

/** Name, batch-ID prefix (suggested from the name while it still follows it), address, contact and logo. */
export function RoasteryCard({ locale, form, errors, onChange, savedLogo }: RoasteryCardProps) {
  const changeName = (name: string): void => {
    // The prefix follows the name until the operator types their own.
    const follows = form.prefix === '' || form.prefix === suggestPrefix(form.name);
    onChange(follows && name.trim() !== '' ? { name, prefix: suggestPrefix(name) } : { name });
  };
  const logoCleared = savedLogo !== null && form.logo.trim() === '';
  return (
    <SetCard id="set-roastery" title={t(locale, 'web.set.section.roastery')}>
      <TextField id="set-name" label={t(locale, 'onb.f.name')} value={form.name} onChange={changeName} error={errorOf(locale, errors, 'name')} autoComplete="organization" />
      <TextField
        id="set-prefix"
        label={t(locale, 'onb.f.prefix')}
        value={form.prefix}
        onChange={(prefix) => onChange({ prefix })}
        error={errorOf(locale, errors, 'prefix')}
        maxLength={8}
        numeric
      />
      <TextField id="set-address" label={t(locale, 'onb.f.address')} value={form.address} onChange={(address) => onChange({ address })} autoComplete="street-address" />
      <TextField id="set-contact" label={t(locale, 'onb.f.contact')} value={form.contact} onChange={(contact) => onChange({ contact })} />
      <TextField
        id="set-logo"
        label={t(locale, 'onb.f.logo')}
        value={form.logo}
        onChange={(logo) => onChange({ logo })}
        hint={savedLogo !== null ? t(locale, 'web.set.noClear') : undefined}
        warnHint={logoCleared}
      />
    </SetCard>
  );
}
