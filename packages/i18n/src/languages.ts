import en from './locales/en.json' with { type: 'json' };
import vi from './locales/vi.json' with { type: 'json' };

type Catalog = Partial<Record<keyof typeof en, string>>;

/**
 * Every language of the app. To add one: its JSON file, one import and one entry here (docs/agents/add-a-language.md).
 * `en` has every key and is what a phrase missing elsewhere shows; `vi` must have every key too.
 */
export const CATALOGS = { en, vi: vi satisfies Record<keyof typeof en, string> } satisfies Record<string, Catalog>;
