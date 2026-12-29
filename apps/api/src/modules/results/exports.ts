// modules/results/exports.ts
// The two Super Admin exports (XLSX, or one CSV for BRD 2.0), streamed with exceljs so a large role never
// builds the whole file in memory. Every string cell goes through csvEscape
// (formula injection, design §13). Coordinates are never exported; location
// flags appear as plain-language findings.

import type { Writable } from 'node:stream';
import ExcelJS from 'exceljs';
import { csvEscape } from '../../shared/utils/csvEscape.js';

export type Cell = string | number | Date | null;

export interface SheetSpec {
  name: string;
  columns: { header: string; width?: number }[];
  rows: Cell[][];
}

const MAX_SHEET_NAME = 31;

/** Excel sheet names: ≤31 chars, none of []:*?/\ , unique within the book. */
export function sheetNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((raw) => {
    const base = (raw.replace(/[[\]:*?/\\]/g, ' ').replace(/^'+|'+$/g, '').trim() || 'Sheet').slice(0, MAX_SHEET_NAME);
    let name = base;
    for (let i = 2; used.has(name.toLowerCase()); i++) {
      const suffix = ` (${i})`;
      name = `${base.slice(0, MAX_SHEET_NAME - suffix.length)}${suffix}`;
    }
    used.add(name.toLowerCase());
    return name;
  });
}

export type ExportFormat = 'xlsx' | 'csv';

/** `results-<role>-<YYYY-MM-DD>.xlsx` (or .csv), the date in India time. */
export function exportFileName(kind: 'results' | 'activity' | 'candidates' | 'top' | 'candidate-report' | 'security', roleName: string | null, at: Date, format: ExportFormat = 'xlsx'): string {
  const slug = roleName ? roleName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'role' : 'all';
  const ist = new Date(at.getTime() + 330 * 60_000).toISOString().slice(0, 10);
  return `${kind}-${slug}-${ist}.${format}`;
}

/**
 * One CSV for all the sheets. The header is the union of the sheets' columns in
 * first-seen order (a column a later sheet adds goes right after the one before it
 * in that sheet), with a leading "Sheet" column when there is more than one sheet.
 */
export function toCsvTable(sheets: SheetSpec[]): { header: string[]; rows: Cell[][] } {
  const header: string[] = [];
  for (const s of sheets) {
    let after = -1;
    for (const c of s.columns) {
      const at = header.indexOf(c.header);
      if (at >= 0) after = at;
      else header.splice(++after, 0, c.header);
    }
  }
  const multi = sheets.length > 1;
  const names = sheetNames(sheets.map((s) => s.name));
  const rows = sheets.flatMap((s, i) => {
    const pos = s.columns.map((c) => header.indexOf(c.header));
    return s.rows.map((r) => {
      const out: Cell[] = header.map(() => null);
      r.forEach((v, k) => {
        const at = pos[k];
        if (at !== undefined && at >= 0) out[at] = v;
      });
      return multi ? [names[i]!, ...out] : out;
    });
  });
  return { header: multi ? ['Sheet', ...header] : header, rows };
}

/** RFC 4180 field: formula-guarded, quoted when it holds a comma, quote or line break. Dates as ISO. */
export function csvField(v: Cell): string {
  if (v === null || v === undefined) return '';
  const raw = v instanceof Date ? v.toISOString() : String(csvEscape(v));
  return /[",\r\n]/.test(raw) ? `"${raw.replace(/"/g, '""')}"` : raw;
}

/** Writes the sheets as one UTF-8 CSV (with a BOM so Excel reads Indian names correctly). */
export async function writeCsv(out: Writable, sheets: SheetSpec[]): Promise<void> {
  const { header, rows } = toCsvTable(sheets);
  const line = (cells: Cell[]) => `${cells.map(csvField).join(',')}\r\n`;
  const write = (chunk: string) =>
    new Promise<void>((resolve, reject) => {
      if (out.write(chunk)) resolve();
      else {
        out.once('drain', resolve);
        out.once('error', reject);
      }
    });
  await write(`\uFEFF${line(header)}`);
  for (const r of rows) await write(line(r));
  // end() without a callback: the compression middleware's res.end rejects a function argument.
  await new Promise<void>((resolve, reject) => {
    out.once('finish', resolve);
    out.once('error', reject);
    out.end();
  });
}

export async function writeWorkbook(out: Writable, sheets: SheetSpec[]): Promise<void> {
  const wb = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: out, useStyles: true });
  const names = sheetNames(sheets.map((s) => s.name));
  sheets.forEach((s, i) => {
    const ws = wb.addWorksheet(names[i]);
    ws.columns = s.columns.map((c) => ({ header: c.header, width: c.width ?? Math.max(12, c.header.length + 2) }));
    ws.getRow(1).font = { bold: true };
    ws.getRow(1).commit();
    for (const row of s.rows) ws.addRow(row.map((v) => csvEscape(v))).commit();
    ws.commit();
  });
  await wb.commit();
}
