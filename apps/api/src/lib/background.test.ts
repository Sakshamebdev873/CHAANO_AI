import { describe, expect, it } from "vitest";
import { reserve, serialize } from "./background.js";

const tick = () => new Promise((r) => setTimeout(r, 5));

describe("per-key lock", () => {
  it("runs two saves for one phone one after another, even when both start before either awaits", async () => {
    const log: string[] = [];
    const save = (name: string) =>
      serialize("+919800000001", async () => {
        log.push(`${name} start`);
        await tick();
        log.push(`${name} end`);
      });
    await Promise.all([save("a"), save("b")]);
    expect(log).toEqual(["a start", "a end", "b start", "b end"]);
  });

  it("keeps the key until the released work settles, not just until the turn starts", async () => {
    const log: string[] = [];
    const first = reserve("k");
    const second = reserve("k");
    await first.turn;
    log.push("first turn");
    first.release(
      (async () => {
        await tick();
        log.push("first written");
      })(),
    );
    await second.turn;
    log.push("second turn");
    second.release();
    expect(log).toEqual(["first turn", "first written", "second turn"]);
  });

  it("a failed save does not block the next one", async () => {
    await expect(serialize("x", async () => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
    await expect(serialize("x", async () => "ok")).resolves.toBe("ok");
  });

  it("different phones do not wait for each other", async () => {
    const log: string[] = [];
    const slow = serialize("p1", async () => {
      await tick();
      log.push("p1");
    });
    const fast = serialize("p2", async () => {
      log.push("p2");
    });
    await Promise.all([slow, fast]);
    expect(log).toEqual(["p2", "p1"]);
  });
});
