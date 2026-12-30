import { beforeAll, afterAll, describe, expect, test, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ChipId } from '@roast/client';
import type { BatchMeta, EventType, RoastEvent } from '@roast/core';
import { initialFlow, initialView, type ViewModel } from '@roast/client';
import { ChipArea } from '../src/components/ChipArea';
import { RoastScreen } from '../src/screens/RoastScreen';
import { saveConfirmed } from '../src/app/chipState';
import { untouchedDraft } from '../src/app/startDraft';
import { THEMES } from '../src/theme/tokens';

const batch = { id: 'PS-1', lot: 'Cầu Đất', weightKg: 15.5, roastedKg: null, operator: 'A', species: 'robusta' } as BatchMeta;
const ev = (type: EventType, t: number): RoastEvent => ({ type, t, bt: 100, et: 200, source: 'auto' });
const AFTER_TP = [ev('CHARGE', 0), ev('TP', 90)];

const memory = (): Pick<Storage, 'getItem' | 'setItem'> => {
  const data = new Map<string, string>();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
};

const area = (over: Partial<Parameters<typeof ChipArea>[0]> = {}): string =>
  renderToStaticMarkup(
    <ChipArea locale="vi" state="ROASTING" batch={batch} events={AFTER_TP} bt={120} send={async () => ({ ok: true, value: null })} storage={memory()} {...over} />,
  );

describe('ChipArea', () => {
  test('after TP it asks one question at a time: the material first, with Đúng and Đổi', () => {
    const html = area();
    expect(html).toContain('data-chip="material"');
    expect(html).not.toContain('data-chip="kg"');
    expect(html).toContain('Robusta');
    expect(html).toContain('Cầu Đất');
    expect(html.match(/>Đúng</g)).toHaveLength(1);
    expect(html.match(/>Đổi</g)).toHaveLength(1);
    expect(html).not.toContain('btn main'); // the only filled accent on the screen is the next mark
  });

  test('the green weight is asked once the material is answered', () => {
    const storage = memory();
    saveConfirmed(storage, 'PS-1', new Set<ChipId>(['material']));
    const html = area({ storage });
    expect(html).toContain('data-chip="kg"');
    expect(html).toContain('15,5');
  });

  test('the area is there, with its class, when there is nothing to ask (so its height never changes)', () => {
    for (const over of [{ events: [ev('CHARGE', 0)] }, { bt: 190 }, { state: 'DEVELOPMENT' as const }, { events: [...AFTER_TP, ev('FC', 480)] }]) {
      const html = area(over);
      expect(html).toContain('class="chips"');
      expect(html).not.toContain('data-chip=');
    }
  });

  test('an answered chip is not asked again, even after a reload (the storage remembers)', () => {
    const storage = memory();
    saveConfirmed(storage, 'PS-1', new Set<ChipId>(['material']));
    const html = area({ storage });
    expect(html).not.toContain('data-chip="material"');
    expect(html).toContain('data-chip="kg"');
  });

  test('a chip takes no focus when it appears and plays no sound', () => {
    const html = area();
    expect(html).not.toMatch(/autofocus/i);
    expect(html).not.toMatch(/<audio|autoplay/i);
    expect(html).not.toContain('role="alert"');
    expect(html).not.toContain('role="dialog"');
    expect(html).not.toContain('<input'); // the editors open only when asked
  });

  test('the English words', () => {
    const html = area({ locale: 'en' });
    expect(html).toContain('>Right<');
    expect(html).toContain('>Change<');
  });
});

describe('the chip area on the roast screen', () => {
  // The chart measures its event labels on a canvas; a screen with marks needs a document that has none.
  beforeAll(() => void vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) }));
  afterAll(() => void vi.unstubAllGlobals());

  const render = (over: Partial<ViewModel>): string =>
    renderToStaticMarkup(
      <RoastScreen
        view={{ ...initialView, locale: 'vi', ...over }}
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
        operator="A"
        onAskOperator={() => {}}
      />,
    );

  test('it sits in the dock before the note button while a batch runs, with or without a chip', () => {
    const quiet = render({ state: 'ROASTING', batch, events: [ev('CHARGE', 0)] });
    const asking = render({ state: 'ROASTING', batch, events: AFTER_TP, live: { at: 0, t: 120, bt: 120, et: 200, ror: 10 } });
    for (const html of [quiet, asking]) {
      expect(html.indexOf('class="chips"')).toBeGreaterThan(html.indexOf('class="dock"'));
      expect(html.indexOf('class="chips"')).toBeLessThan(html.indexOf('note-slot'));
    }
    expect(quiet).not.toContain('data-chip=');
    expect(asking).toContain('data-chip="material"');
  });

  test('near first crack (BT at 185 or more) it keeps its place and asks nothing', () => {
    const html = render({ state: 'ROASTING', batch, events: AFTER_TP, live: { at: 0, t: 400, bt: 186, et: 220, ror: 8 } });
    expect(html).toContain('class="chips"');
    expect(html).not.toContain('data-chip=');
  });

  test('before Charge and after Drop there is no chip area (the next-batch card is there)', () => {
    for (const state of ['IDLE', 'SUMMARY'] as const) expect(render({ state, summary: null })).not.toContain('class="chips"');
  });
});
