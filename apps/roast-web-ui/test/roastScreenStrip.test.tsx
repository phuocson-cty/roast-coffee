import { describe, expect, test } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { initialFlow, initialView, type FlowState, type ViewModel } from '@roast/client';
import type { BatchMeta, BatchSummary } from '@roast/core';
import { RoastScreen } from '../src/screens/RoastScreen';
import { untouchedDraft } from '../src/app/startDraft';
import { THEMES } from '../src/theme/tokens';

const summary: BatchSummary = {
  batchId: 'PS-1',
  totalSec: 605,
  chargeBt: 200,
  tp: null,
  dryEnd: null,
  fc: { t: 480, bt: 196 },
  sc: null,
  dropBt: 210.4,
  phases: { drying: null, maillard: null, development: null },
  dtr: 20,
  weightLossPct: null,
  gasAir: [],
  notes: [],
};
const batch = { id: 'PS-1', lot: 'Lot', weightKg: 15, roastedKg: null, operator: 'A' } as BatchMeta;
const flow: FlowState = initialFlow();

const render = (over: Partial<ViewModel>, note = ''): string =>
  renderToStaticMarkup(
    <RoastScreen
      view={{ ...initialView, locale: 'vi', ...over }}
      flow={flow}
      tokens={THEMES.dark}
      offline={false}
      onRun={() => {}}
      note={note}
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

describe('RoastScreen after Drop', () => {
  test('the last-batch strip takes the place of the phase bar, and the mark bar stays', () => {
    const html = render({ state: 'SUMMARY', summary, batch });
    expect(html).toContain('laststrip');
    expect(html).not.toContain('class="phase');
    expect(html).toContain('PS-1');
    expect(html).toContain('Chi tiết'); // the Details button
    expect(html).toContain('id="weight-kg"'); // the roasted-weight field
    expect(html).toContain('data-slot="start"');
    expect(html).toContain('data-slot="drop"');
  });

  test('the strip has an Edit button, and the edit form is closed until it is pressed (the strip stays one fixed-height row)', () => {
    const html = render({ state: 'SUMMARY', summary, batch });
    expect(html).toMatch(/aria-expanded="false"[^>]*>Sửa</);
    expect(html).not.toContain('bfields'); // nothing opens by itself
    expect(html).not.toContain('laststrip-edit card'); // the panel (the button is laststrip-editbtn)
    // The roasted weight keeps its own field and command.
    expect(html).toContain('id="weight-kg"');
    // With no batch (nothing to edit) there is no Edit button.
    expect(render({ state: 'SUMMARY', summary, batch: null })).not.toContain('Sửa<');
  });

  test('the strip carries a short id and a short save label for a narrow screen, and the full ones for a wide one', () => {
    const html = render({ state: 'SUMMARY', summary: { ...summary, batchId: 'PS-20261212-03' }, batch });
    expect(html).toContain('laststrip-id-long">PS-20261212-03<');
    expect(html).toContain('laststrip-id-short">#03<');
    expect(html).toContain('wb-long">Lưu khối lượng<');
    expect(html).toContain('wb-short">Lưu<');
    expect(html).toMatch(/<input id="weight-kg"[^>]*aria-label="[^"]+"/); // the weight field keeps its name
    // Only the total stays on a narrow strip: the other figures are marked to give way.
    expect(html).toMatch(/class="laststrip-fig"><small>Tổng/);
    expect(html).toMatch(/class="laststrip-fig laststrip-fig-more laststrip-fig-fc"><small>FC/);
  });

  test('the edit panel marks itself as the owner of Esc only while it is open', () => {
    expect(render({ state: 'SUMMARY', summary, batch })).not.toContain('data-owns-escape');
  });

  test('while roasting or idle the phase bar is there and the strip is not', () => {
    for (const state of ['IDLE', 'ROASTING', 'DEVELOPMENT'] as const) {
      const html = render({ state, summary: null });
      expect(html, state).toMatch(/class="phase( empty)?"/);
      expect(html, state).not.toContain('laststrip');
    }
  });

  test('with no batch the slot is blank: no grey track', () => {
    expect(render({ state: 'IDLE', summary: null })).toContain('class="phase empty" aria-hidden="true"');
  });

  test('a summary state with no summary yet keeps the phase bar', () => {
    const html = render({ state: 'SUMMARY', summary: null });
    expect(html).toContain('class="phase');
    expect(html).not.toContain('laststrip');
  });
});

describe('where each control is on the roast screen', () => {
  const chart = (html: string): string => html.slice(html.indexOf('class="chartwrap"'), html.indexOf('class="dock"'));
  const dock = (html: string): string => html.slice(html.indexOf('class="dock"'), html.indexOf('class="actions"'));

  test('one screen in the same order in every state: readings, strip slot, chart, dock, mark bar', () => {
    for (const state of ['IDLE', 'ROASTING', 'DEVELOPMENT', 'SUMMARY'] as const) {
      const html = render({ state, summary: state === 'SUMMARY' ? summary : null, batch: state === 'IDLE' ? null : batch });
      const at = ['class="cards"', 'class="slot"', 'class="chartwrap"', 'class="dock"', 'class="marks"'].map((part) => html.indexOf(part));
      expect(at.every((i) => i >= 0), state).toBe(true);
      expect([...at].sort((a, b) => a - b), state).toEqual(at);
    }
  });

  test('under the chart there are the six marks and nothing else: no abort, reference, past or e-mail button, no gas or air', () => {
    for (const state of ['IDLE', 'ROASTING', 'DEVELOPMENT', 'SUMMARY'] as const) {
      const html = render({ state, summary: null, batch: state === 'IDLE' ? null : batch, email: { ready: true, defaultTo: null, queued: 0 } });
      expect(html, state).not.toContain('data-secondary=');
      expect(html, state).not.toContain('gasair');
      expect(html.slice(html.indexOf('class="marks"')).match(/<button/g), state).toHaveLength(6);
    }
  });

  test('the small readings are one line: ET, the extra channels, then DTR', () => {
    const html = render({ state: 'ROASTING', batch, live: { at: 0, t: 500, bt: 180, et: 212.3, ror: 8, extra: { CT: 143.9 } }, nowT: 500, dtr: 9.2 });
    const line = html.slice(html.indexOf('class="cards-small"'), html.indexOf('class="slot"'));
    expect(line.replace(/<[^>]*>/g, ' ')).toMatch(/ET\s+212,3\s+CT\s+143,9\s+DTR\s+9,2%/);
  });

  test('the six mark slots stay in order', () => {
    const html = render({ state: 'ROASTING', batch });
    const at = ['start', 'tp', 'dry', 'fc', 'sc', 'drop'].map((id) => html.indexOf(`data-slot="${id}"`));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  test('the dock holds the next-batch card before Charge and after Drop, the question while roasting, the note button on the chart', () => {
    for (const state of ['IDLE', 'SUMMARY'] as const) {
      const html = dock(render({ state, summary: null }));
      expect(html, state).toContain('nextcard');
      expect(html, state).not.toContain('class="chips"');
    }
    for (const state of ['ROASTING', 'DEVELOPMENT'] as const) {
      const page = render({ state, batch });
      const html = dock(page);
      expect(html, state).toContain('class="chips"');
      expect(chart(page), state).toContain('class="note-slot">');
      expect(html, state).not.toContain('nextcard');
    }
  });

  test('the note box is there in every state (never remounted), hidden while no batch runs and closed until asked for', () => {
    for (const state of ['IDLE', 'ROASTING', 'DEVELOPMENT', 'SUMMARY'] as const) {
      const html = chart(render({ state, batch: state === 'IDLE' ? null : batch }));
      expect(html.match(/class="notebox"/g), state).toHaveLength(1);
      expect(html, state).toMatch(/class="notebox" hidden=""/);
      const running = state === 'ROASTING' || state === 'DEVELOPMENT';
      expect(html.includes('class="note-slot" hidden=""'), state).toBe(!running);
    }
  });

  test('the legend lies over the chart, and names gas and air only when the running batch has them', () => {
    const plain = render({ state: 'ROASTING', batch });
    expect(plain).toContain('class="chart-legend"');
    expect(plain).not.toContain('class="l-g"');
    expect(plain).not.toContain('class="l-a"');
    // Gas/air events draw no marker, so this needs no canvas to measure a label with.
    const gas = { type: 'GAS_AIR', t: 10, bt: 100, et: 200, source: 'cli', payload: { gas: 60, air: 3 } } as const;
    const logged = render({ state: 'ROASTING', batch, events: [gas] });
    expect(logged).toContain('class="l-g"');
    expect(logged).toContain('class="l-a"');
  });

  test('a note not yet sent is still in the box after Drop, and in the next batch', () => {
    for (const state of ['ROASTING', 'SUMMARY', 'IDLE'] as const) {
      const html = chart(render({ state, batch: state === 'IDLE' ? null : batch, summary: state === 'SUMMARY' ? summary : null }, 'fs1q xanh'));
      expect(html, state).toContain('value="fs1q xanh"');
      expect(html.match(/class="notebox"/g), state).toHaveLength(1);
    }
  });

  test('the toast the app hands in is drawn over the chart', () => {
    const html = renderToStaticMarkup(
      <RoastScreen
        view={{ ...initialView, locale: 'vi' }}
        flow={flow}
        tokens={THEMES.dark}
        offline={false}
        onRun={() => {}}
        onAddNote={async () => true}
        note=""
        onNote={() => {}}
        send={async () => ({ ok: true, value: null })}
        onDetails={() => {}}
        onDiscard={() => {}} onError={() => {}}
        draft={untouchedDraft}
        onDraft={() => {}}
        operator="A"
        onAskOperator={() => {}}
        toast={<div className="toast">x</div>}
      />,
    );
    expect(html.indexOf('class="toast"')).toBeGreaterThan(html.indexOf('class="chartwrap"'));
    expect(html.indexOf('class="toast"')).toBeLessThan(html.indexOf('class="dock"'));
  });
});
