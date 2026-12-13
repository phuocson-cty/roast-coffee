import { LOCALES, languageName, type Locale } from '@roast/i18n';

/** A list of every language, each by its own name. `label` names the control; the top bar hides it (theme.css). */
export function LanguageSelect({ value, label, onChange }: { value: Locale; label: string; onChange(locale: Locale): void }) {
  return (
    <label className="lang-pick">
      <span className="lang-label">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value as Locale)}>
        {LOCALES.map((l) => (
          <option key={l} value={l}>
            {languageName(l)}
          </option>
        ))}
      </select>
    </label>
  );
}
