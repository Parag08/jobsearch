import { describe, it, expect } from "vitest";
import { buildCvIntakePrompt, CV_INTAKE, parseCvIntake, parseConfirmedRoles, newRoles, roleFromForm } from "./cv-intake";

const CV = `Sam Lee
Product Manager, Acme Pay (Singapore)    2021 - 2024
- Launched instant payouts to 40,000 merchants
- Cut onboarding time from 9 days to 2

Analyst, Northwind    2018-2021
• Built the weekly pricing report used by 12 country teams`;

const reply = (roles: unknown) => JSON.stringify({ roles });

describe("cv intake", () => {
  it("asks for JSON and carries the CV text once", () => {
    const p = buildCvIntakePrompt(CV);
    expect(p).toContain("Launched instant payouts");
    expect(p).toMatch(/word for word/i);
    expect(p).toMatch(/JSON/);
  });

  it("keeps roles and points that are in the CV, word for word", () => {
    const r = parseCvIntake(
      reply([
        { org: "Acme Pay", title: "Product Manager", dates: "2021 - 2024", points: ["Launched instant payouts to 40,000 merchants", "Cut onboarding time from 9 days to 2"] },
        { org: "Northwind", title: "Analyst", dates: "2018-2021", points: ["Built the weekly pricing report used by 12 country teams"] },
      ]),
      CV,
    );
    expect(r.roles.map((x) => x.org)).toEqual(["Acme Pay", "Northwind"]);
    expect(r.roles[0]!.points).toHaveLength(2);
    expect(r.dropped).toBe(0);
  });

  it("drops a point, org or date the CV does not contain", () => {
    const r = parseCvIntake(
      reply([
        { org: "Acme Pay", title: "Product Manager", dates: "2019 - 2024", points: ["Launched instant payouts to 90,000 merchants", "Cut onboarding   time from 9 days to 2"] },
        { org: "Globex", title: "Director", dates: null, points: [] },
      ]),
      CV,
    );
    expect(r.roles).toHaveLength(1);
    expect(r.roles[0]!.dates).toBeNull();
    expect(r.roles[0]!.points).toEqual(["Cut onboarding time from 9 days to 2"]);
    expect(r.dropped).toBe(3);
  });

  it("reads JSON inside a code fence and fails closed on anything else", () => {
    const fenced = "```json\n" + reply([{ org: "Northwind", title: "Analyst", dates: null, points: [] }]) + "\n```";
    expect(parseCvIntake(fenced, CV).roles).toHaveLength(1);
    expect(parseCvIntake("sorry, no", CV).roles).toEqual([]);
  });

  it("caps roles and points per role", () => {
    const text = Array.from({ length: 30 }, (_, i) => `Org${i} Role${i} did thing number ${i}`).join("\n");
    const many = Array.from({ length: 30 }, (_, i) => ({ org: `Org${i}`, title: `Role${i}`, dates: null, points: Array(20).fill(`did thing number ${i}`) }));
    const r = parseCvIntake(reply(many), text);
    expect(r.roles).toHaveLength(CV_INTAKE.maxRoles);
    expect(r.roles[0]!.points.length).toBeLessThanOrEqual(CV_INTAKE.maxPoints);
  });

  it("re-checks the confirmed roles sent back by the page", () => {
    const ok = parseConfirmedRoles(JSON.stringify([{ org: " Acme Pay ", title: "PM", dates: null, points: [" a point "] }]));
    expect(ok).toEqual([{ org: "Acme Pay", title: "PM", dates: null, points: ["a point"] }]);
    expect(parseConfirmedRoles("{")).toBeNull();
    expect(parseConfirmedRoles(JSON.stringify([{ org: "", title: "PM", dates: null, points: [] }]))).toBeNull();
  });

  it("skips roles already in the bank", () => {
    const roles = [
      { org: "Acme Pay", title: "Product Manager", dates: null, points: [] },
      { org: "Northwind", title: "Analyst", dates: null, points: [] },
    ];
    expect(newRoles(roles, [{ org: "acme pay", role: "product manager" }]).map((r) => r.org)).toEqual(["Northwind"]);
  });

  it("reads a role typed by hand", () => {
    const f = new FormData();
    f.set("org", " Acme Pay ");
    f.set("title", "Product Manager");
    f.set("dates", "2021 - 2024");
    expect(roleFromForm(f)).toEqual({ ok: true, value: { org: "Acme Pay", title: "Product Manager", dates: "2021 - 2024", points: [] } });
    f.set("org", "");
    expect(roleFromForm(f).ok).toBe(false);
  });
});
