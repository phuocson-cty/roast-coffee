import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Result } from '@roast/core';
import type { ViewModel } from '@roast/client';
import { t } from '@roast/i18n';
import type { Command, PublicSettings } from '@roast/protocol/browser';
import { errorText } from '../app/errorText';
import { BatchCard } from '../components/settings/BatchCard';
import { EmailCard } from '../components/settings/EmailCard';
import { LanguageCard } from '../components/settings/LanguageCard';
import { MachineCard } from '../components/settings/MachineCard';
import { ResetCard } from '../components/settings/ResetCard';
import { RoasteryCard } from '../components/settings/RoasteryCard';
import { formFromSettings, validateForm, type FormErrors, type SettingsForm } from '../settings/form';
import { settingsAvailability } from '../settings/resetConfirm';
import { shouldLoadSettings } from '../settings/session';
import { restartNotice, restartNoticeKey } from '../settings/restart';
import { formDirty, mergeAfterSave, saveState, shouldAdopt } from '../settings/saveState';
import type { SettingsApi } from '../settings/useSettings';

export interface SettingsScreenProps {
  view: ViewModel;
  api: SettingsApi;
  /** Whether the Settings tab is showing. The screen stays mounted (hidden) so unsaved edits survive a tab switch. */
  active: boolean;
  /** The gated send of the app (the test e-mail asks for the PIN first). */
  send(c: Command): Promise<Result<unknown>>;
  notify(text: string, kind: 'info' | 'error'): void;
  onAskReset(): void;
  /** True for a screen made right after a deliberate lock: its first run must not read (and so ask for the PIN) again. */
  afterLock?: boolean;
  /** The "This device" card (operator and PIN) and the voices. They are not part of the form, so they are shown even while the settings are not loaded. */
  device: ReactNode;
}

/**
 * The settings form: one Save for every section, field errors under the fields, and the danger zone at the end. The form
 * is made from the settings roastd reports and is made again after each save, reset or clean reload, so what is shown after
 * a save is what roastd stored. A reload never replaces edits that are not saved.
 */
export function SettingsScreen({ view, api, active, send, notify, onAskReset, device, afterLock = false }: SettingsScreenProps) {
  const { locale } = view;
  const { settings, settingsFrom, machines, load } = api;
  const [form, setForm] = useState<SettingsForm | null>(null);
  const [saving, setSaving] = useState(false);

  // `base` is the settings the form was made from: Save diffs against it (so only what the operator changed is sent) and
  // "unsaved" is judged against it. The form follows `settings` (a first load, a save, a reset): a plain reload that arrives
  // while there are unsaved edits is not adopted; what a save or reset stored always is. Settings changed elsewhere never make
  // a clean form look edited, because the comparison is with `base`, not with the incoming settings.
  const [base, setBase] = useState<PublicSettings | null>(null);
  const baseRef = useRef(base);
  baseRef.current = base;
  const formRef = useRef<SettingsForm | null>(null);
  formRef.current = form;
  const dirty = base !== null && form !== null && formDirty(base, form);
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;
  // The form as it was sent by the running save: what the operator typed after that survives the answer.
  const sentRef = useRef<SettingsForm | null>(null);
  useEffect(() => {
    if (settings && shouldAdopt(settingsFrom, baseRef.current, formRef.current)) {
      const fresh = formFromSettings(settings);
      const sent = sentRef.current;
      const current = formRef.current;
      sentRef.current = null;
      setBase(settings);
      setForm(settingsFrom === 'write' && sent !== null && current !== null ? mergeAfterSave(fresh, sent, current) : fresh);
    }
  }, [settings, settingsFrom]);

  // Opening the tab reads the settings (asking for the PIN when the connection is locked); a form with edits is left alone.
  // A reconnect while the tab is open reads only what was never loaded: it must not pop up a PIN dialog over a form
  // that is already there.
  const loadingRef = useRef(api.loading);
  loadingRef.current = api.loading;
  const loadedRef = useRef(base !== null);
  loadedRef.current = base !== null;
  const wasActive = useRef(false);
  const skipFirst = useRef(afterLock);
  useEffect(() => {
    const skip = skipFirst.current;
    skipFirst.current = false;
    const wasShowing = wasActive.current;
    wasActive.current = active;
    const go = shouldLoadSettings({
      active,
      wasActive: wasShowing,
      connected: view.connected,
      loaded: loadedRef.current,
      dirty: dirtyRef.current,
      loading: loadingRef.current,
      skipFirst: skip,
    });
    if (go) void load();
  }, [active, view.connected, load]);

  const change = useCallback((patch: Partial<SettingsForm>): void => {
    setForm((f) => (f === null ? f : { ...f, ...patch }));
  }, []);

  const state = useMemo(() => (base && form ? saveState(base, form) : null), [base, form]);
  const errors: FormErrors = useMemo(() => {
    if (!form) return {};
    const e = validateForm(form);
    // The check that sends decides the rest (the password): its field gets its message.
    if (state?.kind === 'blocked' && state.error !== 'password') e[state.error] = state.key;
    return e;
  }, [form, state]);
  const passwordKey = state?.kind === 'blocked' && state.error === 'password' ? state.key : null;

  const save = async (): Promise<void> => {
    if (state?.kind !== 'ready' || saving || form === null) return;
    setSaving(true);
    sentRef.current = form;
    try {
      const result = await api.save(state.patch);
      if (result.ok) notify(t(locale, restartNoticeKey(restartNotice(result.value, view.state))), 'info');
      else {
        sentRef.current = null; // nothing was stored: no answer will come to merge
        notify(errorText(locale, result), 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const sendTest = async (to: string): Promise<string | null> => {
    const result = await send({ cmd: 'test_email', to, locale });
    if (result.ok) {
      notify(t(locale, 'mail.testSent', { to }), 'info');
      return null;
    }
    return errorText(locale, result);
  };

  const canSave = state?.kind === 'ready' && !saving;
  const blockedText = dirty && state?.kind === 'blocked' ? t(locale, state.key) : null;

  return (
    <div className="set" hidden={!active} aria-busy={api.loading}>
      <h2 className="set-title">{t(locale, 'web.set.title')}</h2>
      {base === null || form === null ? (
        <>
        <div className="card set-note" role={api.locked || api.error ? 'alert' : 'status'}>
          {api.locked ? (
            <>
              <span>{t(locale, 'web.set.locked')}</span>
              <button type="button" className="btn set-btn" onClick={() => void load()}>
                {t(locale, 'web.set.unlock')}
              </button>
            </>
          ) : api.error !== null ? (
            <>
              <span>{api.error}</span>
              <button type="button" className="btn set-btn" onClick={() => void load()}>
                {t(locale, 'web.batches.retry')}
              </button>
            </>
          ) : (
            <span>{t(locale, 'list.loading')}</span>
          )}
        </div>
        <div className="set-grid">{device}</div>
        </>
      ) : (
        <>
          {api.error !== null && (
            <div className="card set-note" role="alert">
              <span>{api.error}</span>
            </div>
          )}
          <fieldset className="set-fs" disabled={saving}>
          <div className="set-grid">
            <LanguageCard locale={locale} form={form} errors={errors} onChange={change} />
            <RoasteryCard locale={locale} form={form} errors={errors} onChange={change} savedLogo={base.roastery?.logo ?? null} />
            <MachineCard locale={locale} form={form} errors={errors} onChange={change} machines={machines} savedPort={base.machine.port} />
            <BatchCard locale={locale} form={form} errors={errors} onChange={change} />
            <EmailCard
              locale={locale}
              form={form}
              errors={errors}
              onChange={change}
              saved={base}
              passwordError={passwordKey ? t(locale, passwordKey) : undefined}
              onTest={sendTest}
            />
            {device}
            <ResetCard locale={locale} allowed={settingsAvailability(view.state).resetAllowed} onOpen={onAskReset} />
          </div>
          </fieldset>
          <div className="set-bar">
            <div className="set-bar-row">
              <button type="button" className="btn main set-btn set-save" disabled={!canSave} onClick={() => void save()}>
                {saving ? t(locale, 'web.set.saving') : t(locale, 'web.set.save')}
              </button>
              {dirty && <span className="set-dirty">{t(locale, 'web.set.dirty')}</span>}
              {blockedText && (
                <span className="set-block err" role="alert">
                  {blockedText}
                </span>
              )}
            </div>
            {api.restartNote !== null && (
              <p className="set-restart" role="status">
                {t(locale, 'web.set.restartNote')}
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
