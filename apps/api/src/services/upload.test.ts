import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { UploadError, parseLeadFile } from "./upload.js";

describe("parseLeadFile", () => {
  it("maps loose CSV headers and strips BOM", async () => {
    const csv = "\uFEFFCustomer Name,Mobile No.,Project Name,City\nRahul,98123 45678,Skyline,Pune\n,,,\n";
    const { kind, rows } = await parseLeadFile(Buffer.from(csv), "leads.CSV");
    expect(kind).toBe("csv");
    expect(rows).toEqual([{ firstName: "Rahul", phone: "98123 45678", project: "Skyline", location: "Pune" }]);
  });

  it("reads xlsx and keeps numeric phones as integers", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Leads");
    ws.addRow(["Name", "Phone", "BHK"]);
    ws.addRow(["Priya", 9812345678, "2BHK"]);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const { kind, rows } = await parseLeadFile(buf, "broker.xlsx");
    expect(kind).toBe("excel");
    expect(rows).toEqual([{ firstName: "Priya", phone: "9812345678", bhk: "2BHK" }]);
  });

  it("rejects files without a phone column", async () => {
    await expect(parseLeadFile(Buffer.from("name,city\nA,B\n"), "x.csv")).rejects.toBeInstanceOf(UploadError);
  });

  it("rejects other file types", async () => {
    await expect(parseLeadFile(Buffer.from("x"), "x.xls")).rejects.toThrow(/csv and .xlsx/);
  });
});
