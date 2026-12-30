import { userInfo } from 'node:os';
import type { BatchSummary, RoastEvent } from '@roast/core';
import type { BatchData, RoasteryInfo } from '@roast/protocol';
import { t, type Locale, type MessageKey } from '@roast/i18n';
import { PHASE_COLORS } from './chart.js';
import { escapeHtml as esc } from '@roast/export';

export interface MailMessage {
  from: string;
  to: string;
  subject: string;
  text: string;
  html: string;
  attachments: Array<{ filename: string; content: Buffer | string; contentType: string; cid?: string }>;
}

export const MISSING = '—';

/** One line of text: control characters (CR and LF among them) become spaces, so a value cannot add a header. */
export const oneLine = (s: string): string => s.replace(/[\p{Cc}\u2028\u2029]+/gu, ' ').trim();

/** `"Name" <address>`, or just the address without a roastery name. */
export function fromHeader(roastery: RoasteryInfo | undefined, from: string): string {
  const name = roastery ? oneLine(roastery.name) : '';
  const address = oneLine(from);
  return name ? `"${name.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}" <${address}>` : address;
}

/** The subject: `<roastery> · <title>`, or the title alone without a roastery. */
export function subjectLine(roastery: RoasteryInfo | undefined, title: string): string {
  const name = roastery ? oneLine(roastery.name) : '';
  return name ? `${name} · ${title}` : title;
}

/** m:ss, seconds rounded half up. */
export function clock(seconds: number): string {
  const total = Math.floor(seconds + 0.5);
  const m = Math.floor(total / 60);
  return `${m}:${String(total - m * 60).padStart(2, '0')}`;
}

/** The numbers, in the reader's language: vi shows `16,0%`, en shows `16.0%`. Temperatures are whole degrees. */
export function numberFormats(locale: Locale) {
  const one = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const whole = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
  const plain = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const known = (v: number | null): v is number => v !== null && Number.isFinite(v);
  return {
    temp: (v: number | null) => (known(v) ? `${whole.format(v)} °C` : MISSING),
    pct: (v: number | null) => (known(v) ? `${one.format(v)}%` : MISSING),
    kg: (v: number | null) => (known(v) ? `${one.format(v)} kg` : MISSING),
    plain: (v: number) => plain.format(v),
  };
}

/** `DD/MM/YYYY HH:mm` in `timeZone`. */
function localDateTime(epochMs: number, timeZone: string): string {
  const parts: Record<string, string> = {};
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  for (const p of fmt.formatToParts(new Date(epochMs))) parts[p.type] = p.value;
  return `${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute}`;
}

/** A length of time in words: `11 phút 45 giây`, or `20 giây` under a minute. */
function duration(seconds: number, locale: Locale): string {
  const total = Math.floor(seconds + 0.5);
  const m = Math.floor(total / 60);
  if (m === 0) return t(locale, 'mail.seconds', { s: total });
  return total === m * 60 ? t(locale, 'mail.minutes', { m }) : t(locale, 'mail.duration', { m, s: total - m * 60 });
}

/** The login roastd runs as; a client sends it when nobody typed a name. */
function ownLogin(): string[] {
  try {
    return [userInfo().username.toLowerCase()];
  } catch {
    return []; // no passwd entry for this uid
  }
}

/** What a client calls itself when nobody typed a name: not a person, so not printed as the roaster. */
const NOT_A_NAME = new Set(['', 'auto', 'web', 'cli', 'tui', 'roast-web', 'roast-coffee', 'roastd-ctl', 'roast', 'pi', 'root', ...ownLogin()]);

export const operatorName = (operator: string): string | null => {
  const name = oneLine(operator);
  return NOT_A_NAME.has(name.toLowerCase()) ? null : name;
};

type Phase = keyof typeof PHASE_COLORS;

interface Section {
  title: string;
  color: string;
  from: number;
  to: number;
  sentences: string[];
}

/** The parts of the roast the recorded marks allow: three with Dry end and First crack, fewer without them. */
function sectionsOf(summary: BatchSummary, locale: Locale): Section[] {
  const fc = summary.fc?.t ?? null;
  const marked = summary.dryEnd?.t ?? null;
  const dry = marked !== null && (fc === null || marked < fc) ? marked : null; // marks in the wrong order: no drying part
  const end = summary.totalSec;
  const part = (key: MessageKey, phase: Phase, from: number, to: number): Section =>
    ({ title: t(locale, key), color: PHASE_COLORS[phase], from, to, sentences: [] });
  if (dry !== null && fc !== null) {
    return [
      part('mail.sec.drying', 'drying', 0, dry),
      part('mail.sec.maillard', 'maillard', dry, fc),
      part('mail.sec.development', 'development', fc, end),
    ];
  }
  if (dry !== null) return [part('mail.sec.drying', 'drying', 0, dry), part('mail.sec.maillard', 'maillard', dry, end)];
  // Dry end not marked: drying runs up to First crack, as on the web.
  if (fc !== null) return [part('mail.sec.drying', 'drying', 0, fc), part('mail.sec.development', 'development', fc, end)];
  return [part('mail.sec.roast', 'maillard', 0, end)];
}

/** One sentence for each thing recorded, filed under the part of the roast it happened in. Fixed wording only. */
function story(events: readonly RoastEvent[], summary: BatchSummary, locale: Locale): Section[] {
  const f = numberFormats(locale);
  const sections = sectionsOf(summary, locale);
  const at = (e: RoastEvent): Section => {
    // Dry end closes the first part; everything else at a boundary opens the next one.
    if (e.type === 'DRY_END') return sections[0]!;
    return [...sections].reverse().find((s) => e.t >= s.from) ?? sections[0]!;
  };
  const marks: Partial<Record<RoastEvent['type'], MessageKey>> = {
    TP: 'mail.s.tp', DRY_END: 'mail.s.dryEnd', FC: 'mail.s.fc', SC: 'mail.s.sc', DROP: 'mail.s.drop',
  };
  for (const e of [...events].sort((a, b) => a.t - b.t)) {
    const time = clock(e.t);
    const into = at(e).sentences;
    if (e.type === 'CHARGE') {
      if (e.bt !== null) into.unshift(t(locale, 'mail.s.charge', { temp: f.temp(e.bt) }));
      continue;
    }
    const mark = marks[e.type];
    if (mark) into.push(t(locale, mark, { time, temp: f.temp(e.bt) }));
    const p = e.payload;
    if (e.type === 'GAS_AIR' && p?.gas !== undefined) into.push(t(locale, 'mail.s.gas', { value: f.plain(p.gas), time }));
    if (e.type === 'GAS_AIR' && p?.air !== undefined) into.push(t(locale, 'mail.s.air', { value: f.plain(p.air), time }));
    if ((e.type === 'GAS_AIR' || e.type === 'NOTE') && p?.text) {
      into.push(t(locale, 'mail.s.note', { time, text: collapse(p.text) }));
    }
  }
  const development = summary.dtr !== null ? sections.find((s) => s.title === t(locale, 'mail.sec.development')) : undefined;
  development?.sentences.push(t(locale, 'mail.s.dtr', { pct: f.pct(summary.dtr) }));
  return sections.filter((s) => s.sentences.length > 0);
}

/** How this batch differs from the one before it of the same lot, in one sentence. */
function comparison(summary: BatchSummary, previous: BatchSummary | null, locale: Locale): string | null {
  if (!previous || summary.dropBt === null || previous.dropBt === null) return null;
  const dTime = Math.round(summary.totalSec) - Math.round(previous.totalSec);
  const dTemp = Math.round(summary.dropBt) - Math.round(previous.dropBt);
  const f = numberFormats(locale);
  const time = dTime === 0
    ? t(locale, 'mail.cmp.sameTime')
    : t(locale, dTime > 0 ? 'mail.cmp.longer' : 'mail.cmp.shorter', { d: duration(Math.abs(dTime), locale) });
  const temp = dTemp === 0
    ? t(locale, 'mail.cmp.sameTemp')
    : t(locale, dTemp > 0 ? 'mail.cmp.hotter' : 'mail.cmp.cooler', { t: f.temp(Math.abs(dTemp)) });
  return t(locale, 'mail.cmp', { time, temp });
}

const collapse = (s: string): string => s.replace(/\s+/g, ' ').trim();

export const INK = '#2b211c';
export const MUTED = '#7a6a60';
export const RULE = '#e8ddd2';
const PAGE = '#f3ede6';
export const BAND = '#3a241a';

export const htmlPage = (lang: Locale, body: string): string =>
  `<!DOCTYPE html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>` +
  `<body style="margin:0;padding:14px 8px;background:${PAGE};font-family:Arial,Helvetica,sans-serif;color:${INK};">` +
  `<div style="max-width:560px;margin:0 auto;">${body}</div></body></html>`;

export function footerLines(roastery: RoasteryInfo | undefined): string[] {
  if (!roastery) return [];
  return [roastery.name, roastery.address, roastery.contact].map((s) => oneLine(s ?? '')).filter((s) => s !== '');
}

export const htmlFooter = (lines: string[]): string =>
  lines.length === 0
    ? ''
    : `<div style="margin-top:24px;padding-top:8px;border-top:1px solid #dddddd;font-size:12px;color:#666666;line-height:1.5;">` +
      lines.map((l, i) => (i === 0 ? `<strong>${esc(l)}</strong>` : esc(l))).join('<br>') +
      `</div>`;

export function composeReport(i: {
  b: BatchData;
  summary: BatchSummary;
  roastery: RoasteryInfo | undefined;
  locale: Locale;
  timeZone: string;
  from: string;
  to: string;
  png: Buffer;
  csv: string;
  logo: { content: Buffer; contentType: string } | null;
  /** The small chart shown in the body; null: none (no readings). */
  chart: Buffer | null;
  /** True for the manager: the mail then says who roasted and compares with the batch before. */
  internal: boolean;
  /** The dropped batch of the same lot before this one, when there is one. */
  previous: BatchSummary | null;
}): MailMessage {
  const { b, summary: s, locale } = i;
  const f = numberFormats(locale);
  const label = (key: MessageKey, vars?: Record<string, string | number>) => t(locale, key, vars);

  const name = i.roastery ? oneLine(i.roastery.name) : '';
  const lot = oneLine(b.meta.lot);
  const heading = label('mail.reportSubject', { id: oneLine(b.meta.id) });
  const when = `${lot} · ${localDateTime(b.meta.chargeAt, i.timeZone)}`;
  const operator = i.internal ? operatorName(b.meta.operator) : null;
  const done = operator ? label('mail.doneBy', { lot, operator }) : label('mail.done', { lot });
  const result = s.dropBt === null
    ? label('mail.resultNoTemp', { duration: duration(s.totalSec, locale) })
    : label('mail.result', { duration: duration(s.totalSec, locale), temp: f.temp(s.dropBt) });

  const figures: Array<[string, string]> = [
    ...(i.internal ? ([[label('mail.operator'), operator ?? MISSING]] as Array<[string, string]>) : []),
    [label('mail.weightIn'), f.kg(b.meta.weightKg)],
    [label('mail.weightOut'), f.kg(b.meta.roastedKg)],
    [label('summary.weightLoss'), b.meta.roastedKg === null ? MISSING : f.pct(s.weightLossPct)],
  ];
  const sections = story(b.events, s, locale);
  const compared = i.internal ? comparison(s, i.previous, locale) : null;
  const attached = label('mail.attached');
  const greeting = label('mail.greeting');
  const regards = label('mail.regards');
  const footer = footerLines(i.roastery);
  const range = (x: Section) => `${clock(x.from)} – ${clock(x.to)}`;

  const text = [
    ...(name ? [name] : []),
    heading,
    when,
    '',
    greeting,
    '',
    `${done} ${result}`,
    '',
    ...figures.map(([k, v]) => `${k}: ${v}`),
    '',
    label('mail.story'),
    ...sections.flatMap((x) => ['', `${x.title} (${range(x)})`, x.sentences.join(' ')]),
    ...(compared ? ['', compared] : []),
    '',
    attached,
    '',
    regards,
    ...footer,
    '',
  ].join('\n');

  const p = (inner: string, style = '') =>
    `<p style="margin:0 0 12px 0;font-size:15px;line-height:1.6;color:${INK};${style}">${inner}</p>`;
  const cell = ([k, v]: [string, string]) =>
    `<td style="width:${Math.floor(100 / figures.length)}%;padding:12px 4px;text-align:center;vertical-align:top;">` +
    `<div style="font-size:12px;color:${MUTED};">${esc(k)}</div>` +
    `<div style="margin-top:3px;font-size:16px;font-weight:bold;color:${INK};">${esc(v)}</div></td>`;

  // The phase bar needs all three shares; a roast with a mark missing has none to draw.
  const { drying, maillard, development } = s.phases;
  const bar = drying && maillard && development
    ? ([['mail.sec.drying', drying, PHASE_COLORS.drying], ['mail.sec.maillard', maillard, PHASE_COLORS.maillard],
        ['mail.sec.development', development, PHASE_COLORS.development]] as const)
    : null;
  const barHtml = bar
    ? `<div style="padding:6px 22px 0 22px;"><table role="presentation" width="100%" cellspacing="2" cellpadding="0"><tr>` +
      bar.map(([key, span, color]) =>
        `<td style="width:${Math.round(span.pct)}%;background:${color};color:#ffffff;font-size:11px;text-align:center;padding:5px 2px;">` +
        `${span.pct >= 24 ? `${esc(label(key))} ` : ''}${Math.round(span.pct)}%</td>`).join('') +
      `</tr></table></div>`
    : '';

  const html = htmlPage(
    locale,
    `<div style="background:#ffffff;border-radius:10px;overflow:hidden;">` +
      // The logo sits on white: one drawn in dark colours would vanish on the band.
      (i.logo
        ? `<div style="padding:16px 22px;"><img src="cid:logo" alt="${esc(name)}" style="display:block;max-width:200px;max-height:80px;border:0;"></div>`
        : '') +
      `<div style="background:${BAND};padding:20px 22px;">` +
      (name ? `<div style="font-size:12px;letter-spacing:2px;text-transform:uppercase;font-weight:bold;color:#e0b98a;">${esc(name)}</div>` : '') +
      `<h1 style="margin:10px 0 0 0;font-size:21px;line-height:1.3;color:#ffffff;">${esc(heading)}</h1>` +
      `<div style="margin-top:6px;font-size:13px;color:#cdbcb0;">${esc(when)}</div></div>` +
      `<div style="padding:20px 22px 0 22px;">` +
      p(esc(greeting)) +
      p(esc(`${done} ${result}`)) +
      `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;border-top:1px solid ${RULE};border-bottom:1px solid ${RULE};"><tr>` +
      figures.map(cell).join('') +
      `</tr></table></div>` +
      (i.chart
        ? `<div style="padding:16px 12px 0 12px;"><img src="cid:chart" alt="${esc(label('mail.chart.alt'))}" width="536" style="display:block;width:100%;height:auto;border:0;"></div>`
        : '') +
      barHtml +
      `<div style="padding:20px 22px 20px 22px;">` +
      `<h2 style="margin:0 0 12px 0;font-size:15px;color:${INK};">${esc(label('mail.story'))}</h2>` +
      sections.map((x) =>
        `<div style="border-left:3px solid ${x.color};padding-left:12px;margin:0 0 16px 0;">` +
        `<div style="font-size:14px;font-weight:bold;color:${INK};">${esc(x.title)} <span style="font-weight:normal;color:${MUTED};">(${range(x)})</span></div>` +
        `<div style="margin-top:4px;font-size:15px;line-height:1.6;color:${INK};">${esc(x.sentences.join(' '))}</div></div>`).join('') +
      (compared ? p(esc(compared)) : '') +
      p(esc(attached)) +
      p([esc(regards), ...footer.map(esc)].join('<br>'), 'margin-top:18px;margin-bottom:0;') +
      `</div></div>`,
  );

  const attachments: MailMessage['attachments'] = [
    ...(i.chart ? [{ filename: `${b.meta.id}-chart.png`, content: i.chart, contentType: 'image/png', cid: 'chart' }] : []),
    { filename: `${b.meta.id}.png`, content: i.png, contentType: 'image/png' },
    { filename: `${b.meta.id}.csv`, content: i.csv, contentType: 'text/csv; charset=utf-8' },
  ];
  if (i.logo) {
    attachments.push({
      filename: i.logo.contentType === 'image/jpeg' ? 'logo.jpg' : 'logo.png',
      content: i.logo.content,
      contentType: i.logo.contentType,
      cid: 'logo',
    });
  }

  return {
    from: fromHeader(i.roastery, i.from),
    to: i.to,
    subject: subjectLine(i.roastery, heading),
    text,
    html,
    attachments,
  };
}

export function composeTest(i: { roastery: RoasteryInfo | undefined; locale: Locale; from: string; to: string }): MailMessage {
  const body = t(i.locale, 'mail.testBody');
  const footer = footerLines(i.roastery);
  return {
    from: fromHeader(i.roastery, i.from),
    to: i.to,
    subject: subjectLine(i.roastery, t(i.locale, 'mail.testSubject')),
    text: [body, ...(footer.length > 0 ? ['', '--', ...footer] : []), ''].join('\n'),
    html: htmlPage(i.locale, `<p style="margin:0;font-size:14px;color:#222222;">${esc(body)}</p>${htmlFooter(footer)}`),
    attachments: [],
  };
}

/** Replaces every occurrence of `secret` in `message` with `***`. Split and join, so regex characters in it are literal. */
export function redact(message: string, secret: string | undefined): string {
  return secret ? message.split(secret).join('***') : message;
}
