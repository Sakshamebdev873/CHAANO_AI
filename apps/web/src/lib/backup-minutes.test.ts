import { describe, expect, it } from "vitest";
import { backupOptions, parseBackupMinutes } from "./backup-minutes";

describe("backupOptions", () => {
  it("lists the standard choices", () => {
    expect(backupOptions(15)).toEqual([5, 10, 15, 20, 30, 45, 60]);
  });
  it("adds a stored value that is not a standard choice, in order", () => {
    expect(backupOptions(25)).toEqual([5, 10, 15, 20, 25, 30, 45, 60]);
    expect(backupOptions(90)).toEqual([5, 10, 15, 20, 30, 45, 60, 90]);
  });
});

describe("parseBackupMinutes", () => {
  it("accepts whole minutes from 1 to 120", () => {
    expect(parseBackupMinutes("1")).toBe(1);
    expect(parseBackupMinutes("20")).toBe(20);
    expect(parseBackupMinutes("120")).toBe(120);
  });
  it("rejects anything else", () => {
    for (const v of ["0", "121", "2.5", "", "abc", null, "-5"]) expect(parseBackupMinutes(v)).toBeNull();
  });
});
