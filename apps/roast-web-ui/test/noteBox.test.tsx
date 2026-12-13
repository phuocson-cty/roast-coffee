import { describe, expect, test } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { NOTE_MAX } from '@roast/protocol/browser';
import { NoteBox } from '../src/components/NoteBox';

const render = (over: Partial<Parameters<typeof NoteBox>[0]> = {}): string =>
  renderToStaticMarkup(<NoteBox locale="vi" active enabled text="" onText={() => {}} onAdd={async () => true} {...over} />);

describe('NoteBox', () => {
  test('a button named after the note, and a field limited to NOTE_MAX with Add, in the screen language', () => {
    const html = render();
    expect(html).toMatch(/class="btn note-open" aria-label="Ghi chú" aria-expanded="false"/);
    expect(html).toContain(`maxLength="${NOTE_MAX}"`);
    expect(html).toContain('Thêm');
    expect(render({ locale: 'en' })).toContain('>Add<');
  });

  test('closed, the box stays in the page with what was typed in it, and the button says text is waiting', () => {
    const html = render({ text: 'fs1q xanh đều' });
    expect(html).toMatch(/class="notebox" hidden=""/);
    expect(html).toContain('value="fs1q xanh đều"');
    expect(html).toContain('note-dot');
    expect(render()).not.toContain('note-dot');
  });

  test('with no batch running the button is hidden too, and the text is kept for the next batch', () => {
    const html = render({ active: false, text: 'fs1q' });
    expect(html).toContain('class="note-slot" hidden=""');
    expect(html).toContain('value="fs1q"');
  });

  test('the field is disabled while the link is down, and Add while the field is empty', () => {
    expect(render({ enabled: false })).toMatch(/<input[^>]*disabled/);
    expect(render()).not.toMatch(/<input[^>]*disabled/);
    expect(render()).toMatch(/<button type="submit"[^>]*disabled/);
  });

  test('it has no dialog markup and takes no focus by itself', () => {
    const html = render();
    expect(html).not.toContain('role="dialog"');
    expect(html).not.toContain('autofocus');
  });
});
