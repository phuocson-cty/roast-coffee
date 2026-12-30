# Adding a language

Everything a person reads on the web screen and in the report emails is in one JSON file per language, in
`packages/i18n/src/locales/`. Adding a language needs no program code beyond two lines. These steps are written for a person or
an AI coding agent.

## Steps

1. Copy `packages/i18n/src/locales/en.json` to `packages/i18n/src/locales/<code>.json`, where `<code>` is the language's
   standard code (a BCP 47 tag): `id`, `es`, `fr`, `pt-BR`, …, with a hyphen and never an underscore.
2. Set `lang.name` to the language's own name, as its speakers write it (`Bahasa Indonesia`, `Español`). It is what the
   language lists show. Every file needs it, a partial one too.
3. Translate the values only. Keep every key and every `{placeholder}` exactly as written.
4. In `packages/i18n/src/languages.ts`, add the import and the entry:

   ```ts
   import id from './locales/id.json' with { type: 'json' };
   // …
   export const CATALOGS = { en, vi: …, id } satisfies Record<string, Catalog>;
   ```

   A code with a hyphen needs quotes: `'pt-BR': ptBR`.
5. Check, from the repo root:

   ```bash
   npx vitest run
   npm run typecheck
   ```

   The tests fail on a key that `en.json` does not have, an empty phrase, placeholders that differ from the English ones, a
   code that is not a proper one, or a missing or repeated `lang.name`.

A partial file is fine: a phrase it does not have shows in English. Delete the lines you have not translated instead of leaving
them empty.

## Words to keep short, and words to keep

- The mark buttons, the tabs and the top bar are small. A phrase much longer than the English one can be cut or pushed out on
  a phone.
- Roasters' terms such as `Charge`, `TP`, `FC`, `SC`, `Drop`, `Dry end`, `Drying`, `Maillard`, `Development` and `DTR` are
  often said in English. The Vietnamese file keeps several of them; do what roasters who speak your language do.

## Look at it on a small phone

Run the app on the simulator (README, "Try it on your computer"), open it in a browser's device view at 320×480 and 375×548,
pick your language in the list at the top, and go through one batch: Charge, the marks, Drop, the Batches tab and Settings.
Look for cut or overlapping text.

The automatic layout check (`apps/roast-web-ui/test/layout/walk.js`) reads Vietnamese labels, so it does not check another
language. Run it if you changed the styles.

## Numbers

The decimal separator follows the language by itself (a comma or a point). Typing a number accepts both.

## The voice (optional)

The spoken announcements need a recorded voice for each language. Without one everything else works, and the sound button says
that there is no voice yet. To add one: `tools/voices/README.md`.

## Not supported yet

- Right-to-left languages.
- Thai, Chinese, Japanese and Korean in the email chart: the chart draws its labels with the DejaVu Sans font on the Pi, which
  has no such letters, so they would show as boxes. The screen and the email text are not affected. A font for them has to be
  installed on the Pi and named in `apps/roastd/src/mail/chart.ts`.

The user guides and the README are only in Vietnamese and English; translating them is welcome and separate.
