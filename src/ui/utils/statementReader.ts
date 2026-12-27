import type { IsoDate } from '@core/types';

export interface ParsedTableRow {
  readonly date: IsoDate;
  readonly details: string;
  readonly debit: number;
  readonly credit: number;
}

export interface StatementReadResult {
  readonly rows: readonly ParsedTableRow[];
  readonly skippedInvalidDates: number;
  readonly monthCounts: ReadonlyArray<{ readonly ym: string; readonly count: number }>;
}

const MONTH_MAP: Readonly<Record<string, string>> = {
  jan: '01',
  january: '01',
  feb: '02',
  february: '02',
  mar: '03',
  march: '03',
  apr: '04',
  april: '04',
  may: '05',
  jun: '06',
  june: '06',
  jul: '07',
  july: '07',
  aug: '08',
  august: '08',
  sep: '09',
  sept: '09',
  september: '09',
  oct: '10',
  october: '10',
  nov: '11',
  november: '11',
  dec: '12',
  december: '12',
};

/**
 * 100% offline, zero-dependency .xlsx ZIP extractor using native DecompressionStream.
 */
async function unzipXlsxXmlFiles(arrayBuffer: ArrayBuffer): Promise<Record<string, string>> {
  const view = new DataView(arrayBuffer);
  const bytes = new Uint8Array(arrayBuffer);

  let eocdOffset = -1;
  const minSearch = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minSearch; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('This file is not a valid .xlsx workbook.');
  }

  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const decoder = new TextDecoder('utf-8');
  const files: Record<string, string> = {};

  let ptr = cdOffset;
  for (let i = 0; i < totalEntries; i += 1) {
    if (ptr + 46 > bytes.length || view.getUint32(ptr, true) !== 0x02014b50) break;
    const method = view.getUint16(ptr + 10, true);
    const compSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOffset = view.getUint32(ptr + 42, true);
    const name = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
    ptr += 46 + nameLen + extraLen + commentLen;

    if (name !== 'xl/sharedStrings.xml' && !name.startsWith('xl/worksheets/sheet')) {
      continue;
    }

    const lhNameLen = view.getUint16(localHeaderOffset + 26, true);
    const lhExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
    const compData = bytes.subarray(dataStart, dataStart + compSize);

    if (method === 0) {
      files[name] = decoder.decode(compData);
    } else if (method === 8) {
      if (typeof DecompressionStream === 'undefined') {
        throw new Error('This browser cannot open .xlsx files offline. Export as .csv instead.');
      }
      const ds = new DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      void writer.write(compData);
      void writer.close();
      const outBuf = await new Response(ds.readable).arrayBuffer();
      files[name] = decoder.decode(outBuf);
    }
  }

  return files;
}

function colLettersToIndex(ref: string): number {
  const match = /^([A-Z]+)/.exec(ref);
  if (!match?.[1]) return 0;
  let idx = 0;
  for (let i = 0; i < match[1].length; i += 1) {
    idx = idx * 26 + (match[1].charCodeAt(i) - 64);
  }
  return idx - 1;
}

async function parseXlsxRows(arrayBuffer: ArrayBuffer): Promise<string[][]> {
  const files = await unzipXlsxXmlFiles(arrayBuffer);
  const parser = new DOMParser();
  const sharedStrings: string[] = [];

  const ssXml = files['xl/sharedStrings.xml'];
  if (ssXml) {
    const ssDoc = parser.parseFromString(ssXml, 'application/xml');
    const sis = ssDoc.getElementsByTagName('si');
    for (let i = 0; i < sis.length; i += 1) {
      const si = sis[i];
      if (!si) continue;
      const ts = si.getElementsByTagName('t');
      let text = '';
      for (let j = 0; j < ts.length; j += 1) {
        text += ts[j]?.textContent ?? '';
      }
      sharedStrings.push(text);
    }
  }

  const sheetKey = Object.keys(files)
    .filter((k) => k.startsWith('xl/worksheets/sheet'))
    .sort()[0];
  if (!sheetKey || !files[sheetKey]) {
    throw new Error('No worksheet found inside this .xlsx file.');
  }

  const shDoc = parser.parseFromString(files[sheetKey], 'application/xml');
  const rowNodes = shDoc.getElementsByTagName('row');
  const rows: string[][] = [];

  for (let i = 0; i < rowNodes.length; i += 1) {
    const node = rowNodes[i];
    if (!node) continue;
    const row: string[] = [];
    const cells = node.getElementsByTagName('c');
    for (let j = 0; j < cells.length; j += 1) {
      const cell = cells[j];
      if (!cell) continue;
      const ref = cell.getAttribute('r') ?? '';
      const colIdx = ref ? colLettersToIndex(ref) : j;
      const cellType = cell.getAttribute('t');
      const vNode = cell.getElementsByTagName('v')[0];
      let val = '';

      if (cellType === 's' && vNode) {
        val = sharedStrings[Number(vNode.textContent)] ?? '';
      } else if (cellType === 'inlineStr') {
        const isNode = cell.getElementsByTagName('is')[0];
        const ts = isNode ? isNode.getElementsByTagName('t') : null;
        if (ts) {
          for (let k = 0; k < ts.length; k += 1) {
            val += ts[k]?.textContent ?? '';
          }
        }
      } else if (vNode) {
        val = vNode.textContent ?? '';
      }
      row[colIdx] = String(val)
        .replace(/\u200b/g, '')
        .trim();
    }
    if (row.some((v) => v && v.length > 0)) rows.push(row);
  }

  return rows;
}

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell.replace(/\u200b/g, '').trim());
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell.replace(/\u200b/g, '').trim());
      cell = '';
      if (row.some((x) => x !== '')) rows.push(row);
      row = [];
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell.replace(/\u200b/g, '').trim());
    if (row.some((x) => x !== '')) rows.push(row);
  }

  return rows;
}

function parseAmount(raw: string | undefined): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/[₹,\s]/g, '');
  const val = Number(cleaned);
  return Number.isFinite(val) ? val : 0;
}

function isValidIso(iso: string): iso is IsoDate {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m?.[1] || !m[2] || !m[3]) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 1990 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  return true;
}

/**
 * Strictly parses Indian bank date formats (including Slice "24 Dec '26",
 * ICICI/Axis "24-Dec-2026", Excel serials, ISO, and DD/MM/YYYY).
 * Returns null instead of silently defaulting to today's month!
 */
export function normalizeStatementDate(raw: string | undefined): IsoDate | null {
  if (!raw) return null;
  const s = raw.replace(/\u200b/g, '').trim();
  if (!s) return null;

  // ISO YYYY-MM-DD (or timestamp starting with it)
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (isoMatch?.[1] && isoMatch[2] && isoMatch[3]) {
    const candidate = `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
    return isValidIso(candidate) ? candidate : null;
  }

  // Excel serial date (e.g., 46023 or 46023.45)
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const days = Math.floor(Number(s));
    const dt = new Date(Date.UTC(1899, 11, 30) + days * 86400000);
    const candidate = dt.toISOString().slice(0, 10);
    return isValidIso(candidate) ? candidate : null;
  }

  // Slice & text formats: "24 Dec '26", "5 Nov 2026", "24-Dec-26", "24/Dec/2026"
  const textMatch = /^(\d{1,2})[\s/-]+([A-Za-z]{3,9})[\s/-]+'?(\d{2,4})$/.exec(s);
  if (textMatch?.[1] && textMatch[2] && textMatch[3]) {
    const dd = textMatch[1].padStart(2, '0');
    const mm = MONTH_MAP[textMatch[2].toLowerCase()];
    const yy = textMatch[3].length === 2 ? `20${textMatch[3]}` : textMatch[3];
    if (mm) {
      const candidate = `${yy}-${mm}-${dd}`;
      return isValidIso(candidate) ? candidate : null;
    }
  }

  // Numeric DD/MM/YYYY, DD-MM-YYYY, DD/MM/YY
  const dmyMatch = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/.exec(s);
  if (dmyMatch?.[1] && dmyMatch[2] && dmyMatch[3]) {
    const dd = dmyMatch[1].padStart(2, '0');
    const mm = dmyMatch[2].padStart(2, '0');
    const yy = dmyMatch[3].length === 2 ? `20${dmyMatch[3]}` : dmyMatch[3];
    const candidate = `${yy}-${mm}-${dd}`;
    return isValidIso(candidate) ? candidate : null;
  }

  return null;
}

function findHeaderRow(rows: readonly string[][]): number {
  const limit = Math.min(rows.length, 30);
  for (let i = 0; i < limit; i += 1) {
    const joined = (rows[i] ?? []).join(' ').toLowerCase();
    const hasDate = joined.includes('date');
    const hasDesc =
      joined.includes('narration') ||
      joined.includes('description') ||
      joined.includes('particular') ||
      joined.includes('detail') ||
      joined.includes('remark');
    const hasAmt =
      joined.includes('debit') ||
      joined.includes('withdrawal') ||
      joined.includes('credit') ||
      joined.includes('deposit') ||
      joined.includes('amount');
    if (hasDate && (hasDesc || hasAmt)) return i;
  }
  return 0;
}

export async function readStatementFile(file: File): Promise<StatementReadResult> {
  const ext = file.name.toLowerCase().split('.').pop() ?? '';
  let rawRows: string[][];

  if (ext === 'xlsx') {
    rawRows = await parseXlsxRows(await file.arrayBuffer());
  } else if (ext === 'csv' || file.type === 'text/csv') {
    rawRows = parseCsvRows(await file.text());
  } else {
    throw new Error('Please upload an Excel (.xlsx) or .csv bank statement.');
  }

  if (rawRows.length < 2) {
    return { rows: [], skippedInvalidDates: 0, monthCounts: [] };
  }

  const headerIdx = findHeaderRow(rawRows);
  const header = (rawRows[headerIdx] ?? []).map((h) => (h ?? '').toLowerCase());

  const dateIdx = header.findIndex((h) => h.includes('date'));
  const descIdx = header.findIndex(
    (h) =>
      h.includes('narration') ||
      h.includes('description') ||
      h.includes('particular') ||
      h.includes('detail') ||
      h.includes('remark'),
  );
  const debitIdx = header.findIndex((h) => h.includes('debit') || h.includes('withdrawal'));
  const creditIdx = header.findIndex((h) => h.includes('credit') || h.includes('deposit'));
  const amountIdx = header.findIndex((h) => h === 'amount' || h.includes('amount'));
  const typeIdx = header.findIndex((h) => h === 'type' || h.includes('cr/dr'));

  const parsed: ParsedTableRow[] = [];
  const monthMap = new Map<string, number>();
  let skippedInvalidDates = 0;

  for (let i = headerIdx + 1; i < rawRows.length; i += 1) {
    const cols = rawRows[i] ?? [];
    const details = (descIdx >= 0 ? cols[descIdx] : cols[1])?.trim() ?? '';
    if (!details) continue;

    // Never fall back to today — skip rows without a valid statement date!
    const date = normalizeStatementDate(dateIdx >= 0 ? cols[dateIdx] : cols[0]);
    if (!date) {
      skippedInvalidDates += 1;
      continue;
    }

    let debit = debitIdx >= 0 ? Math.abs(parseAmount(cols[debitIdx])) : 0;
    let credit = creditIdx >= 0 ? Math.abs(parseAmount(cols[creditIdx])) : 0;

    if (debit === 0 && credit === 0 && amountIdx >= 0) {
      const signed = parseAmount(cols[amountIdx]);
      const typeFlag = (typeIdx >= 0 ? cols[typeIdx] : '')?.toLowerCase() ?? '';
      if (typeFlag.includes('cr')) {
        credit = Math.abs(signed);
      } else if (signed < 0 || typeFlag.includes('dr')) {
        debit = Math.abs(signed);
      } else if (signed > 0) {
        debit = Math.abs(signed);
      }
    }

    if (debit === 0 && credit === 0) continue;

    parsed.push({ date, details, debit, credit });
    const ym = date.slice(0, 7);
    monthMap.set(ym, (monthMap.get(ym) ?? 0) + 1);
  }

  const monthCounts = [...monthMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([ym, count]) => ({ ym, count }));

  return { rows: parsed, skippedInvalidDates, monthCounts };
}
