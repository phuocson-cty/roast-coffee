import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { EmailBox } from '../src/components/EmailBox';
import { PromptDialog } from '../src/components/PromptDialog';

const chosen = '<option value="en" selected="">English</option>';

test('both places that send a report offer the language, set to the one of the phone', () => {
  const box = createElement(EmailBox, { batchId: 'PS-1', defaultTo: null, locale: 'en', send: async () => ({ ok: true as const, value: null }), notify: () => {} });
  expect(renderToStaticMarkup(box)).toContain(chosen);
  const dialog = createElement(PromptDialog, { locale: 'en', prompt: { kind: 'email', field: 0, values: [''] }, error: null, onSubmit: () => {}, onCancel: () => {} });
  expect(renderToStaticMarkup(dialog)).toContain(chosen);
});
