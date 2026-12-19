import { parse as parseCsv } from "csv-parse/sync";
import ExcelJS from "exceljs";

export const MAX_UPLOAD_ROWS = 2000;

export type RawRow = Record<string, string>;

/** Header → field. Brokers' Excel headers vary a lot, so match loosely. */
const HEADER_ALIASES: Record<string, string[]> = {
  firstName: ["name", "firstname", "fullname", "customername", "leadname", "clientname", "customer"],
  phone: ["phone", "mobile", "phonenumber", "mobilenumber", "mobileno", "phoneno", "contact", "contactnumber", "contactno", "whatsapp", "whatsappnumber", "number"],
  project: ["project", "projectname", "property", "propertyname"],
  location: ["location", "city", "area", "locality"],
  budget: ["budget", "pricerange", "price"],
  bhk: ["bhk", "configuration", "config", "unittype"],
  source: ["source", "leadsource", "portal", "channel"],
  message: ["message", "comments", "comment", "remarks", "notes", "requirement"],
  consent: ["consent", "optin", "optedin", "whatsappconsent"],
};

const normaliseHeader = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");

function buildHeaderMap(headers: string[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const header of headers) {
    const key = normaliseHeader(header);
    for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
      if (aliases.includes(key) && ![...map.values()].includes(field)) {
        map.set(header, field);
        break;
      }
    }
  }
  return map;
}

export class UploadError extends Error {}

function remap(rows: RawRow[], headers: string[]): RawRow[] {
  const headerMap = buildHeaderMap(headers);
  if (![...headerMap.values()].includes("phone")) {
    throw new UploadError(`No phone column found. Headers seen: ${headers.join(", ") || "(none)"}`);
  }
  return rows
    .map((row) => {
      const out: RawRow = {};
      for (const [header, field] of headerMap) {
        const v = row[header]?.replaceAll("\0", ""); // a UTF-16 file read as UTF-8, or a stray NUL: Postgres refuses it
        if (v !== undefined && v !== "") out[field] = v;
      }
      return out;
    })
    .filter((row) => Object.keys(row).length > 0); // ",,," lines and blank Excel rows
}

function parseCsvBuffer(buffer: Buffer): RawRow[] {
  let rows: RawRow[];
  try {
    rows = parseCsv(buffer, { columns: true, bom: true, skip_empty_lines: true, trim: true, relax_column_count: true, relax_quotes: true }) as RawRow[];
  } catch (err) {
    // An open quote or the like: say which line, not "internal error".
    const at = (err as { lines?: number }).lines;
    throw new UploadError(`This CSV could not be read${at ? ` (problem near line ${at})` : ""}. Open it in Excel, save it again as CSV and retry.`);
  }
  return remap(rows, rows.length ? Object.keys(rows[0] as RawRow) : []);
}

function cellText(cell: ExcelJS.Cell): string {
  const v = cell.value;
  if (v === null || v === undefined) return "";
  // Phones stored as numbers: avoid "9.81234e9" by printing the integer.
  if (typeof v === "number") return Number.isInteger(v) ? v.toFixed(0) : String(v);
  if (v instanceof Date) return v.toISOString().slice(0, 10); // not "Sat Dec 19 2026 17:49:10 GMT+0530 (India Standard Time)"
  return cell.text.trim();
}

async function parseXlsxBuffer(buffer: Buffer): Promise<RawRow[]> {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  } catch {
    throw new UploadError("This file could not be opened as an Excel sheet. Save it again as .xlsx or .csv and retry.");
  }
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new UploadError("The workbook has no sheets");

  const headers: string[] = [];
  sheet.getRow(1).eachCell({ includeEmpty: true }, (cell, col) => {
    headers[col - 1] = cellText(cell);
  });

  const rows: RawRow[] = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const out: RawRow = {};
    headers.forEach((h, i) => {
      if (h) out[h] = cellText(row.getCell(i + 1));
    });
    if (Object.values(out).some((v) => v !== "")) rows.push(out);
  });
  return remap(rows, headers.filter(Boolean));
}

export async function parseLeadFile(buffer: Buffer, filename: string): Promise<{ kind: "csv" | "excel"; rows: RawRow[] }> {
  const ext = filename.toLowerCase().split(".").pop();
  let rows: RawRow[];
  let kind: "csv" | "excel";
  if (ext === "csv") {
    rows = parseCsvBuffer(buffer);
    kind = "csv";
  } else if (ext === "xlsx") {
    rows = await parseXlsxBuffer(buffer);
    kind = "excel";
  } else {
    throw new UploadError("Only .csv and .xlsx files are supported");
  }
  if (rows.length > MAX_UPLOAD_ROWS) throw new UploadError(`Too many rows (${rows.length}). Max is ${MAX_UPLOAD_ROWS}.`);
  return { kind, rows };
}

export const isTruthy = (v: string | undefined) => /^(y|yes|true|1|haan|ha)$/i.test((v ?? "").trim());
