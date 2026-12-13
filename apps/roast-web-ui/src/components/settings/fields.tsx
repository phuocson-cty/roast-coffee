import type { ReactNode } from 'react';
import { decimalSeparator, t, type Locale } from '@roast/i18n';
import type { FormErrors, SettingsForm } from '../../settings/form';

/** What every settings card gets: the form, its errors by field, and one way to change fields. */
export interface CardProps {
  locale: Locale;
  form: SettingsForm;
  errors: FormErrors;
  onChange(patch: Partial<SettingsForm>): void;
}

interface FieldShell {
  id: string;
  label: string;
  /** A short explanation under the field; replaced by the error while there is one. */
  hint?: string;
  error?: string;
  /** Styles the hint as a warning (a cleared field that cannot be cleared). */
  warnHint?: boolean;
}

/** The text under a field: the error when there is one, else the hint. One element so the cell keeps its place. */
function Message({ id, hint, error, warnHint }: Pick<FieldShell, 'id' | 'hint' | 'error' | 'warnHint'>) {
  if (error) {
    return (
      <p id={`${id}-m`} className="sf-m err" role="alert">
        {error}
      </p>
    );
  }
  return (
    <p id={`${id}-m`} className={warnHint ? 'sf-m warn-hint' : 'sf-m'}>
      {hint ?? ''}
    </p>
  );
}

const describedBy = (id: string, hint?: string, error?: string): string | undefined => (hint || error ? `${id}-m` : undefined);

export interface TextFieldProps extends FieldShell {
  value: string;
  onChange(value: string): void;
  type?: 'text' | 'password' | 'email';
  inputMode?: 'text' | 'decimal' | 'numeric' | 'email';
  autoComplete?: string;
  placeholder?: string;
  maxLength?: number;
  /** Digits are shown tabular and the field keeps its width. */
  numeric?: boolean;
  disabled?: boolean;
}

export function TextField(p: TextFieldProps) {
  return (
    <div className="sf">
      <label className="sf-l" htmlFor={p.id}>
        {p.label}
      </label>
      <input
        id={p.id}
        className={p.numeric ? 'sf-in num-in' : 'sf-in'}
        type={p.type ?? 'text'}
        inputMode={p.inputMode}
        autoComplete={p.autoComplete ?? 'off'}
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        placeholder={p.placeholder}
        maxLength={p.maxLength}
        disabled={p.disabled}
        value={p.value}
        aria-invalid={p.error ? true : undefined}
        aria-describedby={describedBy(p.id, p.hint, p.error)}
        onChange={(e) => p.onChange(e.target.value)}
      />
      <Message id={p.id} hint={p.hint} error={p.error} warnHint={p.warnHint} />
    </div>
  );
}

/** A number as typed: the form keeps it with a point (a comma typed in either language is stored as a point), vi shows a comma. */
export function NumberField({ locale, value, onChange, ...p }: Omit<TextFieldProps, 'value' | 'onChange' | 'inputMode' | 'numeric'> & { locale: Locale; value: string; onChange(value: string): void }) {
  const shown = decimalSeparator(locale) === ',' ? value.replace('.', ',') : value;
  return <TextField {...p} numeric inputMode="decimal" value={shown} onChange={(v) => onChange(v.replace(',', '.'))} />;
}

export interface SelectFieldProps extends FieldShell {
  value: string;
  onChange(value: string): void;
  options: ReadonlyArray<{ value: string; label: string; disabled?: boolean }>;
}

export function SelectField(p: SelectFieldProps) {
  return (
    <div className="sf">
      <label className="sf-l" htmlFor={p.id}>
        {p.label}
      </label>
      <select
        id={p.id}
        className="sf-in"
        value={p.value}
        aria-invalid={p.error ? true : undefined}
        aria-describedby={describedBy(p.id, p.hint, p.error)}
        onChange={(e) => p.onChange(e.target.value)}
      >
        {p.options.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
      </select>
      <Message id={p.id} hint={p.hint} error={p.error} />
    </div>
  );
}

export function CheckField({ id, label, checked, onChange, hint }: { id: string; label: string; checked: boolean; onChange(v: boolean): void; hint?: string }) {
  return (
    <div className="sf sf-check">
      <label className="sf-ck" htmlFor={id}>
        <input id={id} type="checkbox" checked={checked} aria-describedby={hint ? `${id}-m` : undefined} onChange={(e) => onChange(e.target.checked)} />
        <span>{label}</span>
      </label>
      {hint ? (
        <p id={`${id}-m`} className="sf-m">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** A card with a heading; `id` is the section anchor. */
export function SetCard({ id, title, children, tone }: { id: string; title: string; children: ReactNode; tone?: 'danger' }) {
  return (
    <section id={id} className={tone === 'danger' ? 'card set-card danger' : 'card set-card'} aria-labelledby={`${id}-h`}>
      <h3 id={`${id}-h`} className="set-h">
        {title}
      </h3>
      {children}
    </section>
  );
}

export function errorOf(locale: Locale, errors: FormErrors, key: keyof SettingsForm): string | undefined {
  const k = errors[key];
  return k === undefined ? undefined : t(locale, k);
}
