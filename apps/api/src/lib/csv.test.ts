import { describe, expect, it } from "vitest";
import { toCsv } from "./csv.js";

const body = (csv: string) => csv.replace(/^﻿/, "").split("\r\n")[1];

describe("toCsv", () => {
  it("starts with a BOM and ends rows with CRLF", () => {
    const csv = toCsv(["a", "b"], [["1", 2]]);
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv).toBe("﻿a,b\r\n1,2\r\n");
  });

  it("quotes a cell with a comma", () => {
    expect(body(toCsv(["a"], [["x,y"]]))).toBe('"x,y"');
  });

  it("doubles quotes inside a quoted cell", () => {
    expect(body(toCsv(["a"], [['say "hi"']]))).toBe('"say ""hi"""');
  });

  it("quotes a cell with a newline", () => {
    const csv = toCsv(["a"], [["l1\nl2"]]);
    expect(csv).toBe('﻿a\r\n"l1\nl2"\r\n');
  });

  it.each(["=SUM(A1)", "+1", "-1", "@x"])("neutralises a formula start: %s", (v) => {
    expect(body(toCsv(["a"], [[v]]))).toBe(`'${v}`);
  });

  it("neutralises a formula even when it also needs quoting", () => {
    expect(body(toCsv(["a"], [["=1,2"]]))).toBe(`"'=1,2"`);
  });

  it("leaves numbers as they are, negative ones included", () => {
    expect(body(toCsv(["a", "b"], [[-5, 0]]))).toBe("-5,0");
  });

  it("writes null and undefined as empty cells", () => {
    expect(body(toCsv(["a", "b", "c"], [[null, undefined, "z"]]))).toBe(",,z");
  });
});
