import { describe, expect, test } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { initialFlow, initialView, type ViewModel } from '@roast/client';
import type { Snapshot } from '@roast/protocol/browser';
import { NextBatchCard } from '../src/components/NextBatchCard';
import { untouchedDraft, type StartDraft } from '../src/app/startDraft';
import { RoastScreen } from '../src/screens/RoastScreen';
import { THEMES } from '../src/theme/tokens';

type Defaults = Snapshot['defaults'];
const server: Defaults = { lot: 'Cau Dat', weightKg: 12.5, species: 'arabica' };

const card = (over: { server?: Defaults; draft?: StartDraft; operator?: string; locale?: 'vi' | 'en'; clockSynced?: boolean } = {}): string =>
  renderToStaticMarkup(
    <NextBatchCard
      locale={over.locale ?? 'vi'}
      server={over.server ?? server}
      draft={over.draft ?? untouchedDraft}
      onDraft={() => {}}
      operator={over.operator ?? 'Lan'}
      onAskOperator={() => {}}
      clockSynced={over.clockSynced ?? true}
    />,
  );

describe('NextBatchCard', () => {
  test('shows the carried-over species, detail and weight, with the detail labelled Nguyên liệu', () => {
    const html = card();
    expect(html).toContain('Nguyên liệu');
    expect(html).toContain('placeholder="Cau Dat"'); // what Charge will record while the field is blank
    expect(html).toContain('value="12,5"'); // a decimal comma in Vietnamese
    expect(html).toContain('inputMode="decimal"');
    // Three species buttons, only the carried one pressed.
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html.match(/aria-pressed="false"/g)).toHaveLength(2);
    expect(html).toMatch(/aria-pressed="true"[^>]*>Arabica</);
  });

  test('a remembered name with the field cleared still shows that name as the placeholder', () => {
    const html = card({ draft: { lot: '', kg: null, species: undefined } });
    expect(html).toContain('placeholder="Cau Dat"');
    expect(html).toMatch(/id="next-material"[^>]*value=""/);
    expect(html).not.toContain('Nguồn gốc');
  });

  test('a placeholder lot is a hint, not text; with no species none is pressed', () => {
    const html = card({ server: { lot: 'Batch-3', weightKg: 15, species: null } });
    expect(html).toContain('placeholder="Batch-3"');
    expect(html).toMatch(/id="next-material"[^>]*value=""/);
    expect(html).not.toContain('aria-pressed="true"');
  });

  test('what the operator typed wins over the server', () => {
    const html = card({ draft: { lot: 'Lam Dong', kg: '9,5', species: 'liberica' } });
    expect(html).toContain('value="Lam Dong"');
    expect(html).toContain('value="9,5"');
    expect(html).toMatch(/aria-pressed="true"[^>]*>Liberica</);
    // Cleared on purpose: no species, although the server has one.
    expect(card({ draft: { ...untouchedDraft, species: null } })).not.toContain('aria-pressed="true"');
  });

  test('a weight that stops Charge is marked invalid', () => {
    expect(card({ draft: { ...untouchedDraft, kg: 'abc' } })).toContain('aria-invalid="true"');
    expect(card({ draft: { ...untouchedDraft, kg: '120' } })).toContain('aria-invalid="true"');
    expect(card()).toContain('aria-invalid="false"');
  });

  test('the operator row asks Ai đang rang? until a name is chosen', () => {
    expect(card({ operator: '' })).toContain('Ai đang rang?');
    const named = card({ operator: 'Lan' });
    expect(named).toContain('>Lan<');
    expect(named).not.toContain('Ai đang rang?');
  });

  test('the English labels, and the clock warning only when the clock is not synced', () => {
    expect(card({ locale: 'en' })).toContain('Material');
    expect(card()).not.toContain('CLOCK NOT SYNCED');
    expect(card({ clockSynced: false })).toContain('CLOCK NOT SYNCED');
  });
});

describe('the dock of the roast screen', () => {
  const screen = (over: Partial<ViewModel>): string =>
    renderToStaticMarkup(
      <RoastScreen
        view={{ ...initialView, locale: 'vi', defaults: server, ...over }}
        flow={initialFlow()}
        tokens={THEMES.dark}
        offline={false}
        onRun={() => {}}
        note=""
        onAddNote={async () => true}
        onNote={() => {}}
        send={async () => ({ ok: true, value: null })}
        onDetails={() => {}}
        onDiscard={() => {}} onError={() => {}}
        draft={untouchedDraft}
        onDraft={() => {}}
        operator="Lan"
        onAskOperator={() => {}}
      />,
    );

  test('the card is there when idle or on the summary, with Charge in its slot', () => {
    for (const state of ['IDLE', 'SUMMARY'] as const) {
      const html = screen({ state });
      expect(html, state).toContain('next-species');
      expect(html, state).toContain('data-slot="start"');
    }
  });

  test('while a batch runs the card is gone', () => {
    for (const state of ['ROASTING', 'DEVELOPMENT'] as const) expect(screen({ state }), state).not.toContain('next-species');
  });
});
