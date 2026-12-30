import { daySummary, numberOfDay, type DayBatch } from '@roast/core';
import { escapeHtml as esc } from '@roast/export';
import { t, type Locale, type MessageKey } from '@roast/i18n';
import type { RoasteryInfo } from '@roast/protocol';
import { BAND, clock, footerLines, fromHeader, htmlFooter, htmlPage, INK, MISSING, MUTED, numberFormats, oneLine, RULE, subjectLine, type MailMessage } from './compose.js';

/** The report of one roast day: the totals, then a line for each batch in the order they were roasted. */
export function composeDay(i: {
  batches: DayBatch[];
  roastery: RoasteryInfo | undefined;
  locale: Locale;
  timeZone: string;
  from: string;
  to: string;
  logo: { content: Buffer; contentType: string } | null;
}): MailMessage {
  const { locale, timeZone } = i;
  const batches = i.batches.filter((b) => b.status !== 'roasting').sort((a, b) => a.chargeAt - b.chargeAt);
  const f = numberFormats(locale);
  const label = (key: MessageKey, vars?: Record<string, string | number>): string => t(locale, key, vars);
  const time = (ms: number, options: Intl.DateTimeFormatOptions): string => new Intl.DateTimeFormat('en-GB', { timeZone, hourCycle: 'h23', ...options }).format(new Date(ms));
  const day = batches[0] ? time(batches[0].chargeAt, { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
  const s = daySummary(batches);
  const heading = label('mail.day.subject', { day });
  const intro = s.bad === 0 ? label('mail.day.good', { n: s.good }) : label('mail.day.goodBad', { n: s.good, bad: s.bad });
  const totals: Array<[string, string]> = [
    [label('mail.weightIn'), f.kg(s.kgIn)],
    [label('mail.weightOut'), s.weighed === 0 ? MISSING : f.kg(s.kgOut)],
    [label('summary.weightLoss'), f.pct(s.lossPct)],
    [label('mail.day.fc'), f.temp(s.fcBt)],
  ];
  const notes = [
    ...(s.weighed > 0 && s.weighed < s.good ? [label('mail.day.weighed', { n: s.weighed, total: s.good })] : []),
    ...(s.fcBt === null ? [] : [label('mail.day.fcNote')]),
  ];
  const head = [label('mail.day.batch'), label('mail.day.coffee'), label('mail.day.in'), label('mail.day.time'), label('mail.day.fcCol'), label('mail.day.drop'), label('mail.weightOut'), label('summary.weightLoss')];
  const rows = batches.map((b) => {
    const { summary } = b;
    const coffee = `${oneLine(b.lot)}, ${f.kg(b.weightKg)}`;
    const start = time(b.chargeAt, { hour: '2-digit', minute: '2-digit' });
    if (b.status === 'aborted') return [numberOfDay(b.id), coffee, start, label('mail.day.badRow'), '', '', '', ''];
    const fc = summary?.fc ? `${clock(summary.fc.t)}, ${f.temp(summary.fc.bt)}` : label('mail.day.unknown');
    return [numberOfDay(b.id), coffee, start, summary ? clock(summary.totalSec) : MISSING, fc, f.temp(summary?.dropBt ?? null), f.kg(b.roastedKg), b.roastedKg === null ? MISSING : f.pct(summary?.weightLossPct ?? null)];
  });
  const name = i.roastery ? oneLine(i.roastery.name) : '';
  const footer = footerLines(i.roastery);

  const text = [
    ...(name ? [name] : []),
    heading,
    '',
    intro,
    ...totals.map(([k, v]) => `${k}: ${v}`),
    ...notes,
    '',
    ...rows.map((r) => head.flatMap((h, n) => (r[n] === '' ? [] : [`${h}: ${r[n]}`])).join(' · ')),
    ...(footer.length > 0 ? ['', '--', ...footer] : []),
    '',
  ].join('\n');

  const cell = (tag: 'td' | 'th', v: string): string =>
    `<${tag} style="padding:7px 5px;border-bottom:1px solid ${RULE};text-align:left;vertical-align:top;font-size:12px;${tag === 'th' ? `color:${MUTED};font-weight:normal;` : `color:${INK};`}">${esc(v)}</${tag}>`;
  const total = ([k, v]: [string, string]): string =>
    `<td style="width:25%;padding:12px 4px;text-align:center;vertical-align:top;"><div style="font-size:12px;color:${MUTED};">${esc(k)}</div>` +
    `<div style="margin-top:3px;font-size:16px;font-weight:bold;color:${INK};">${esc(v)}</div></td>`;
  const html = htmlPage(
    locale,
    `<div style="background:#ffffff;border-radius:10px;overflow:hidden;">` +
      (i.logo ? `<div style="padding:16px 22px;"><img src="cid:logo" alt="${esc(name)}" style="display:block;max-width:200px;max-height:80px;border:0;"></div>` : '') +
      `<div style="background:${BAND};padding:20px 22px;">` +
      (name ? `<div style="font-size:12px;letter-spacing:2px;text-transform:uppercase;font-weight:bold;color:#e0b98a;">${esc(name)}</div>` : '') +
      `<h1 style="margin:10px 0 0 0;font-size:21px;line-height:1.3;color:#ffffff;">${esc(heading)}</h1></div>` +
      `<div style="padding:20px 14px;"><p style="margin:0 8px 12px 8px;font-size:15px;line-height:1.6;color:${INK};">${esc(intro)}</p>` +
      `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;border-top:1px solid ${RULE};border-bottom:1px solid ${RULE};"><tr>${totals.map(total).join('')}</tr></table>` +
      notes.map((n) => `<p style="margin:8px 8px 0 8px;font-size:12px;color:${MUTED};">${esc(n)}</p>`).join('') +
      `<table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin-top:16px;"><tr>${head.map((h) => cell('th', h)).join('')}</tr>` +
      rows.map((r) => `<tr>${r.map((v) => cell('td', v)).join('')}</tr>`).join('') +
      `</table>${htmlFooter(footer)}</div></div>`,
  );
  return {
    from: fromHeader(i.roastery, i.from),
    to: i.to,
    subject: subjectLine(i.roastery, heading),
    text,
    html,
    attachments: i.logo ? [{ filename: i.logo.contentType === 'image/jpeg' ? 'logo.jpg' : 'logo.png', content: i.logo.content, contentType: i.logo.contentType, cid: 'logo' }] : [],
  };
}
