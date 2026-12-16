// Open questions: what Riya is told after one, and how it rides on the rep card. No DB, no network.
import { beforeAll, describe, expect, it } from "vitest";

process.env.DATABASE_URL ??= "postgresql://unused@localhost/unused";

let esc: typeof import("./escalationService.js");
let hooks: typeof import("../routes/hooks.js");
beforeAll(async () => {
  esc = await import("./escalationService.js");
  hooks = await import("../routes/hooks.js");
});

describe("what Riya is told after an open question", () => {
  it("say the confirm line, no handoff, then go on with the questions", () => {
    const next = hooks.nextStep("WARM", {}, undefined, "noted");
    expect(next).toContain("Yeh main hamare expert se confirm karwa ke bataati hoon.");
    expect(next).toContain("Do NOT hand off");
    expect(next).toContain("next qualification question");
    // The usual step still follows.
    expect(next).toContain("offer a visit slot");
  });

  it("a repeat of a noted question gets the same instruction; no question, no change", () => {
    expect(hooks.nextStep("WARM", {}, undefined, "already_noted")).toContain("Do NOT hand off");
    expect(hooks.nextStep("WARM", {})).not.toContain("confirm karwa");
  });

  it("junk still just closes the chat", () => {
    expect(hooks.nextStep("JUNK", {}, undefined, "noted")).toBe("junk: thank them politely and close the chat");
  });
});

describe("rep card why line", () => {
  it("adds the open question after the reason, in the same variable", () => {
    expect(esc.withQuestion("Score 88 · visit booked: Sat 11am", "photos aur floor plan")).toBe("Score 88 · visit booked: Sat 11am · Asked: photos aur floor plan");
    expect(esc.withQuestion("Score 88", undefined)).toBe("Score 88");
  });

  it("keeps it on one line and cuts a long question", () => {
    const why = esc.withQuestion("Score 80", `kaunsa floor\nkhali hai ${"x".repeat(300)}`);
    expect(why).not.toContain("\n");
    expect(why.length).toBeLessThan(150);
    expect(why.endsWith("…")).toBe(true);
  });
});
