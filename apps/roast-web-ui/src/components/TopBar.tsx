import { isRoasting } from '@roast/core';
import { secondaryFor, type FlowState, type PillId, type ViewModel } from '@roast/client';
import { t, type Locale, type MessageKey } from '@roast/i18n';
import { useEffect, useRef, useState } from 'react';
import { closesEditPanel, EDIT_PANEL_ATTR } from '../app/useHotkeys';
import { formatNumber } from '../numfmt';
import { shortBatchId } from '../review/lastBatchLine';
import { THEME_NAMES, type ThemeName } from '../theme/tokens';
import type { VoiceStatus } from '../voice/voiceState';
import { RemoveButton } from './MarkControls';
import { LanguageSelect } from './LanguageSelect';
import { VoiceButton } from './VoiceButton';
import { menuScreen, menuShown, pressClosesMenu } from './topMenu';

export type TabId = 'roast' | 'batches' | 'settings';
const TABS: readonly TabId[] = ['roast', 'batches', 'settings'];
/** The phone layout of theme.css. */
const PHONE_QUERY = '(max-width: 599.98px)';

export interface TopBarProps {
  view: ViewModel;
  bridgeError: string | null;
  tab: TabId;
  onTab(tab: TabId): void;
  theme: ThemeName;
  onTheme(name: ThemeName): void;
  /** This phone picks its own language. */
  onLocale(locale: Locale): void;
  /** The Details screen is open: it has these buttons itself. */
  detailsOpen?: boolean;
  voice: VoiceStatus;
  onVoice(): void;
  flow: FlowState;
  onRun(id: PillId): void;
  onEndDay?(): void;
}

/**
 * Link state, device status, recording and the batch line; while a batch runs on the Roast tab, Abort (two presses, as
 * armed by the flow); the sound button; and the menu: the Roast tab's other buttons, the tabs, the language and the theme. On a phone the menu is behind
 * ☰ (the CSS decides: it is the same buttons in every layout).
 */
export function TopBar({ view, bridgeError, tab, onTab, theme, onTheme, onLocale, detailsOpen = false, voice, onVoice, flow, onRun, onEndDay }: TopBarProps) {
  const { locale, connected, batch } = view;
  const live = connected && bridgeError === null;
  const recording = isRoasting(view.state);
  const link = live ? t(locale, 'web.status.connected') : view.reconnecting ? t(locale, 'web.status.reconnecting') : t(locale, 'web.status.roastdDown');
  const dotClass = live ? 'dot ok' : view.reconnecting ? 'dot wait' : 'dot bad';
  const device = view.device;
  const secondary = tab === 'roast' && !detailsOpen ? secondaryFor({ state: view.state, emailReady: view.email.ready }) : [];
  const actions = secondary.filter((id) => id !== 'abort');
  const armed = flow.mode === 'confirm' && flow.armed?.pill === 'abort';

  // With beans in the drum the day cannot end; once they have left, ending it drops the batch as well.
  const endable = tab === 'roast' && !detailsOpen && !!view.snapshot?.day && (!recording || view.snapshot.changeover?.kind === 'out');

  const screen = menuScreen(view.state, tab);
  const [openedOn, setOpenedOn] = useState<string | null>(null);
  // Forgotten while rendering, not in an effect: the new screen's buttons are never drawn in the open menu.
  if (openedOn !== null && openedOn !== screen) setOpenedOn(null);
  const menuOpen = menuShown(openedOn, screen);
  const setMenuOpen = (open: boolean): void => setOpenedOn(open ? screen : null);
  const menu = useRef<HTMLDivElement>(null);
  const menuBtn = useRef<HTMLButtonElement>(null);
  // Open, the menu takes Esc (see EDIT_PANEL_ATTR) and closes on it, on a press anywhere else, or when the screen turns into
  // the layout that shows these buttons in the bar itself (left open it would go on taking Esc there).
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent): void => {
      if (!closesEditPanel(e)) return;
      e.preventDefault();
      setMenuOpen(false);
      menuBtn.current?.focus();
    };
    const onPress = (e: PointerEvent): void => {
      if (pressClosesMenu(e.target as Node, menu.current, menuBtn.current)) setMenuOpen(false);
    };
    const onLayout = (): void => setMenuOpen(false);
    const phone = window.matchMedia(PHONE_QUERY);
    phone.addEventListener('change', onLayout);
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPress);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPress);
      phone.removeEventListener('change', onLayout);
    };
  }, [menuOpen]);

  return (
    <header className="top">
      <div className="top-info">
        <span className="top-item link" role="status">
          <span className={dotClass} aria-hidden="true" />
          {/* The dot says it when all is well; the words only when it is not. */}
          <span className={live ? 'sr-only' : 'link-text'}>{link}</span>
        </span>
        {live && device && device.status !== 'ok' && <span className="top-item warn">{t(locale, `web.device.${device.status}`)}</span>}
        {live && recording && (
          <>
            <span className="top-item rec">● {t(locale, 'web.status.recording')}</span>
            <span className="top-item num samples">{t(locale, 'web.status.samples', { n: view.samples.length })}</span>
          </>
        )}
        {live && recording && batch ? (
          <span className="top-item batch-line" title={batch.id}>
            {[shortBatchId(batch.id), batch.lot, `${formatNumber(locale, batch.weightKg, 1)} kg`, batch.operator].filter((part) => part !== '').join(' · ')}
          </span>
        ) : live ? (
          <span className="top-item batch-line">{t(locale, 'web.top.ready')}</span>
        ) : null}
        {live && !view.clockSynced && <span className="top-item warn">{t(locale, 'web.status.clockNotSynced')}</span>}
        {live && view.email.queued > 0 && <span className="top-item num">{t(locale, 'web.status.mailQueued', { n: view.email.queued })}</span>}
      </div>
      {secondary.includes('abort') && (
        <button
          type="button"
          className={['btn', 'stop', 'top-abort', armed ? 'armed' : '', live ? '' : 'off'].filter(Boolean).join(' ')}
          data-secondary="abort"
          aria-disabled={!live || undefined}
          aria-pressed={armed}
          onClick={() => onRun('abort')}
        >
          <span>{t(locale, 'web.pill.abort')}</span>
          {armed && <small>{t(locale, 'web.confirm.again')}</small>}
        </button>
      )}
      {endable && onEndDay && <RemoveButton locale={locale} disabled={!live} onRemove={onEndDay} label={t(locale, 'web.day.end')} />}
      <VoiceButton locale={locale} status={voice} onPress={onVoice} />
      <button
        ref={menuBtn}
        type="button"
        className="btn menu-btn"
        aria-label={t(locale, 'web.top.menu')}
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen(!menuOpen)}
      >
        ☰
      </button>
      <div
        ref={menu}
        className={menuOpen ? 'top-menu open' : 'top-menu'}
        {...(menuOpen ? { [EDIT_PANEL_ATTR]: '' } : {})}
        onClick={(e) => {
          if ((e.target as Element).closest('button')) setMenuOpen(false);
        }}
      >
        {actions.length > 0 && (
          <div className="top-actions">
            {actions.map((id) => (
              <button
                key={id}
                type="button"
                className={live ? 'btn' : 'btn off'}
                data-secondary={id}
                aria-disabled={!live || undefined}
                onClick={() => onRun(id)}
              >
                {t(locale, `web.pill.${id}` as MessageKey)}
              </button>
            ))}
          </div>
        )}
        <nav className="tabs" aria-label="tabs">
          {TABS.map((id) => (
            <button key={id} type="button" className={id === tab ? 'tab-btn on' : 'tab-btn'} aria-current={id === tab ? 'page' : undefined} onClick={() => onTab(id)}>
              {t(locale, `web.tab.${id}`)}
            </button>
          ))}
          <LanguageSelect
            value={locale}
            label={t(locale, 'web.lang.label')}
            onChange={(l) => {
              onLocale(l);
              setMenuOpen(false);
            }}
          />
          <label className="theme-pick">
            <span className="sr-only">{t(locale, 'web.theme.label')}</span>
            <select value={theme} onChange={(e) => {
              onTheme(e.target.value as ThemeName);
              setMenuOpen(false);
            }}>
              {THEME_NAMES.map((name) => (
                <option key={name} value={name}>
                  {t(locale, `web.theme.${name}`)}
                </option>
              ))}
            </select>
          </label>
        </nav>
      </div>
    </header>
  );
}
