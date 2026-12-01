// Pure CSV helpers (RFC 4180). No React Native imports: covered by Node tests.

export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  // Lists of plain values read well as "a; b"; anything nested is kept as JSON so it can be read back.
  const plain = Array.isArray(value) && value.every(item => item === null || typeof item !== 'object');
  const text = plain ? value.join('; ') : typeof value === 'object' ? JSON.stringify(value) : String(value);
  // Neutralize spreadsheet formula injection (also after leading spaces, and the full-width signs some spreadsheets
  // accept), then quote when needed. Real numbers are left alone so negative values stay numeric.
  const safe = typeof value !== 'number' && /^[\s]*[=+\-@＝＋－＠]|^[\t\r]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(headers: string[], rows: unknown[][]) {
  return [headers, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
