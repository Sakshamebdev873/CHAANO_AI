import { romanizeHindi } from "./hindi";
import { formatInr } from "./repBrief";

/**
 * Sach Sheet: the all-in cost of a flat, so the buyer sees stamp duty, registration and the maintenance deposit
 * up front (hidden costs are the top trust complaint). Numbers match `Demo Heights - Knowledge Base text
 * (15 Dec).md`: change both together. Base prices already include GST and parking (KB).
 */
export interface UnitBand {
  bhk: "2" | "3";
  carpetMinSqft: number;
  carpetMaxSqft: number;
  priceMinInr: number;
  priceMaxInr: number;
}

export const PROJECT_UNITS: readonly UnitBand[] = [
  { bhk: "2", carpetMinSqft: 750, carpetMaxSqft: 820, priceMinInr: 72e5, priceMaxInr: 85e5 },
  { bhk: "3", carpetMinSqft: 1050, carpetMaxSqft: 1150, priceMinInr: 98e5, priceMaxInr: 1.18e7 },
];

const STAMP_DUTY = 0.06;
const REGISTRATION_INR = 30_000;
const MAINTENANCE_PER_SQFT_MONTH = 3.5;
const MAINTENANCE_MONTHS = 24;

/** "3 BHK", "3bhk", "3" → the band; anything else → undefined. */
export function unitFor(bhk: string | null | undefined): UnitBand | undefined {
  const n = /(\d)/.exec(romanizeHindi(bhk ?? ""))?.[1];
  return PROJECT_UNITS.find((u) => u.bhk === n);
}

export interface CostSheet {
  bhk: string;
  carpet: string;
  base: string;
  stampDutyInr: [number, number];
  registrationInr: number;
  maintenanceDepositInr: [number, number];
  allInInr: [number, number];
}

const fmtSqft = (n: number) => n.toLocaleString("en-IN");

export function costSheet(bhk: string | null | undefined): CostSheet | null {
  const u = unitFor(bhk);
  if (!u) return null;
  const stamp: [number, number] = [Math.round(u.priceMinInr * STAMP_DUTY), Math.round(u.priceMaxInr * STAMP_DUTY)];
  const maint: [number, number] = [
    Math.round(MAINTENANCE_MONTHS * MAINTENANCE_PER_SQFT_MONTH * u.carpetMinSqft),
    Math.round(MAINTENANCE_MONTHS * MAINTENANCE_PER_SQFT_MONTH * u.carpetMaxSqft),
  ];
  return {
    bhk: `${u.bhk} BHK`,
    carpet: `${fmtSqft(u.carpetMinSqft)}–${fmtSqft(u.carpetMaxSqft)} sq ft`,
    base: `${formatInr(u.priceMinInr)}–${formatInr(u.priceMaxInr)}`,
    stampDutyInr: stamp,
    registrationInr: REGISTRATION_INR,
    maintenanceDepositInr: maint,
    allInInr: [u.priceMinInr + stamp[0] + REGISTRATION_INR + maint[0], u.priceMaxInr + stamp[1] + REGISTRATION_INR + maint[1]],
  };
}

const range = ([a, b]: [number, number], round = (n: number) => n) => `${formatInr(round(a))}–${formatInr(round(b))}`;
const wholeLakh = (n: number) => Math.round(n / 1e5) * 1e5;

/** The trust line every price message carries. */
export function trustLine(rera: string, possession: string): string {
  return `RERA ${rera} · Possession ${possession}`;
}

/** One line, " · " separated, for Riya to send word for word. */
export function costSheetText(sheet: CostSheet, rera: string, possession: string): string {
  return [
    `${sheet.bhk}, carpet ${sheet.carpet}`,
    `Price ${sheet.base} (GST + parking included)`,
    `Stamp duty ~${range(sheet.stampDutyInr)}`,
    `Registration ₹${sheet.registrationInr.toLocaleString("en-IN")}`,
    `Maintenance deposit ~${range(sheet.maintenanceDepositInr)}`,
    `All-in ~${range(sheet.allInInr, wholeLakh)}`,
    trustLine(rera, possession),
  ].join(" · ");
}
