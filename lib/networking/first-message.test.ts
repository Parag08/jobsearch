import { describe, it, expect } from "vitest";
import { buildFirstMessagePrompt, checkFirstMessage, cleanMessage, FIRST_MESSAGE, messageFacts } from "./first-message";
import { buildMessageContext } from "../outreach";
import type { Contact, Project } from "../types";

const contact: Contact = {
  id: "c1", name: "Ray Tan", network: { name: "INSEAD", class: "25D", campus: "Singapore" }, company: "Lumen Bank", role: "Product Lead",
  location: null, warmth: "cold", status: "not-contacted", interests: ["payments"], interactions: [], nextFollowup: null,
};
const project = { id: "p1", name: "Payments revamp", org: "Acme", role: "PM", dates: "2022", skills: ["payments"], bullets: [{ text: "SECRET BULLET 40%" }] } as unknown as Project;

describe("first message", () => {
  it("builds a compact prompt from the contact, shared ground and the user's ask", () => {
    const p = buildFirstMessagePrompt(buildMessageContext(contact, [project]), { ask: "15 minutes about the payments team", sender: "Sam" });
    expect(p).toContain("Ray Tan");
    expect(p).toContain("Product Lead at Lumen Bank");
    expect(p).toContain("INSEAD 25D");
    expect(p).toContain("Payments revamp");
    expect(p).toContain("15 minutes about the payments team");
    expect(p).not.toContain("SECRET BULLET");
    expect(p.length).toBeLessThan(1500);
  });

  it("flags a number the user did not give, hype and length", () => {
    const allowed = "15 minutes about the payments team";
    expect(checkFirstMessage("Hi Ray, could I ask for 15 minutes about the payments team?", allowed)).toEqual([]);
    expect(checkFirstMessage("Hi Ray, I grew revenue 40% and am passionate about payments.", allowed).map((i) => i.kind)).toEqual(["banned-word", "number"]);
    expect(checkFirstMessage(Array(FIRST_MESSAGE.maxWords + 5).fill("word").join(" "), allowed).map((i) => i.kind)).toEqual(["length"]);
  });

  it("allows numbers from the given facts only, not from the prompt's own rules", () => {
    const facts = messageFacts(buildMessageContext(contact, [project]), "a short call");
    expect(checkFirstMessage("Hi Ray, fellow INSEAD 25D here.", facts)).toEqual([]);
    expect(checkFirstMessage(`I led ${FIRST_MESSAGE.maxWords} people.`, facts).map((i) => i.kind)).toEqual(["number"]);
  });

  it("strips quotes and a subject line the model may add", () => {
    expect(cleanMessage('"Hi Ray,\n\nQuick question."')).toBe("Hi Ray,\n\nQuick question.");
    expect(cleanMessage("Subject: Hello\nHi Ray")).toBe("Hi Ray");
  });
});
