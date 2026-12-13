/** The Gmail preset: the server settings that choosing Gmail fills in. */
export const GMAIL = { host: 'smtp.gmail.com', port: 465, secure: true } as const;

/** NFD, marks stripped, đ/Đ to d/D, the initials of the words, uppercase, at most 8; `PS` when nothing is left. */
export function suggestPrefix(name: string): string {
  const plain = name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
  const initials = plain
    .split(/[^A-Za-z0-9]+/)
    .filter((w) => w !== '')
    .map((w) => w[0])
    .join('');
  return initials.toUpperCase().slice(0, 8) || 'PS';
}
