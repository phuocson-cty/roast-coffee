import { t, type Locale } from '@roast/i18n';

const FORMATS = ['csv', 'json', 'png'] as const;

/** Downloads of one batch: the CSV, the JSON and the chart as a PNG, from the export routes of roast-web. */
export function ExportLinks({ batchId, locale }: { batchId: string; locale: Locale }) {
  const base = `/api/batches/${encodeURIComponent(batchId)}`;
  return (
    <div className="exports">
      <span className="lbl">{t(locale, 'web.export.title')}</span>
      <div className="dl-row">
        {FORMATS.map((format) => (
          <a key={format} className="btn dl" download href={`${base}/export.${format}`}>
            <span>{t(locale, `web.export.${format}`)}</span>
          </a>
        ))}
      </div>
    </div>
  );
}
