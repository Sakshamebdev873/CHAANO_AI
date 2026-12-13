// Naming helpers only: no Cloudinary calls.
import { beforeAll, describe, expect, it } from "vitest";

process.env.DATABASE_URL ??= "postgresql://unused@localhost/unused";

let mod: typeof import("./storage.js");
beforeAll(async () => {
  mod = await import("./storage.js");
});

describe("safeFileName", () => {
  it.each([
    ["Leads Dec (final).xlsx", "leads-dec-final.xlsx"],
    ["../../etc/passwd", "passwd"],
    ["C:\\Users\\x\\leads.csv", "leads.csv"],
    ["99acres_export.CSV", "99acres-export.csv"],
    ["संपर्क.csv", "file.csv"],
    [".env", "env"],
  ])("%s -> %s", (input, expected) => {
    expect(mod.safeFileName(input)).toBe(expected);
  });
});

describe("storageKey", () => {
  const now = new Date("2026-12-13T10:00:00Z");

  it("puts raw files under chhaano/<area>/<date>/ and keeps the extension", () => {
    expect(mod.storageKey("lead-uploads", "Leads Dec.xlsx", "raw", now)).toMatch(/^chhaano\/lead-uploads\/2026-12-13\/[0-9a-f]{8}-leads-dec\.xlsx$/);
  });

  it("drops the extension for images", () => {
    expect(mod.storageKey("images", "Tower A.JPG", "image", now)).toMatch(/^chhaano\/images\/2026-12-13\/[0-9a-f]{8}-tower-a$/);
  });

  it("gives two uploads of the same name different keys", () => {
    expect(mod.storageKey("lead-uploads", "a.csv", "raw", now)).not.toBe(mod.storageKey("lead-uploads", "a.csv", "raw", now));
  });
});

describe("storage.isConfigured", () => {
  it("is false in tests (vitest blanks the Cloudinary vars)", () => {
    expect(mod.storage.isConfigured()).toBe(false);
  });
});
