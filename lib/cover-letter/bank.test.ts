import { describe, it, expect } from "vitest";
import ownerBankJson from "@/data/cvbuilder/letter-bank.json";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import demoBankJson from "@/data/demo/letter-bank.json";
import { NEUTRAL_LETTER_BANK, letterBankFor } from "./bank";
import { buildCoverLetterPrompt, buildLetterBrief, parseLetterBank } from "./index";
import { FakeDb } from "../repos/fake-db";
import { profileRow, type Profile } from "../repos/rows";
import type { JdExtract } from "../types";
import { freshVisitorDb, DEMO_USER_ID } from "../db/demo";
import { listApplications } from "../repos/applications";
import { cannedText } from "../demo/canned";
import { draftCoverLetter, editCoverLetter, letterText } from "../services/cover-letter";
import { exportLetter } from "../services/export-cv";
import JSZip from "jszip";

const ownerBank = parseLetterBank(ownerBankJson);
const ownerPersonalStrings = [
  ownerBank.spineAnchor,
  ownerBank.usefulOpener,
  ownerBank.logistics,
  ownerBank.close,
  ...ownerBank.implementationTriads,
  "INSEAD",
];
const ownerStrings = [ownerBank.signOff, ...ownerPersonalStrings];

function expectNoOwnerText(text: string, strings = ownerStrings) {
  for (const s of strings) expect(text, `text contains "${s}"`).not.toContain(s);
}

function profile(userId: string, letterBank?: Profile["letterBank"]): Profile {
  return {
    userId, displayName: "Sam Lee", targetGeos: [], roleFamilies: [], targetTitles: [], excludedTitles: [],
    networks: [], visaContext: null, premiumLlmBudgetUsdMonth: 0, contactLines: [], cvExtras: [],
    ...(letterBank ? { letterBank } : {}),
  };
}

const jd: JdExtract = { company: "Acme", role: "Product Manager", roleFamily: "product", sectorPath: [], skills: [], keywords: [], seniority: "mid", visaNote: null, location: null };

describe("letterBankFor", () => {
  it("never bundles the owner's corpus into the server code", () => {
    const src = readFileSync(join(__dirname, "bank.ts"), "utf8");
    expect(src).not.toMatch(/data\/cvbuilder/);
  });

  it("gives a signed-up user without a bank the neutral one, with no owner text in it or in the prompt", async () => {
    const db = new FakeDb();
    db.seed("profiles", [profileRow(profile("owner", ownerBank)), profileRow(profile("mallory"))]);
    const bank = await letterBankFor({ db, userId: "mallory" });
    expect(bank).toEqual(NEUTRAL_LETTER_BANK);
    expectNoOwnerText(JSON.stringify(bank), ownerPersonalStrings);

    const brief = buildLetterBrief({ jd, gaps: [], cvBullets: [], contacts: [], firmDetail: "Ships weekly.", bank, applicantName: "Sam Lee" });
    if ("needs" in brief) throw new Error("expected a brief");
    const prompt = buildCoverLetterPrompt(brief);
    expectNoOwnerText(prompt, ownerPersonalStrings);
    expect(prompt).not.toContain('""');
    expect(prompt).toContain(NEUTRAL_LETTER_BANK.close);
  });

  it("gives each user their own stored bank and only theirs", async () => {
    const db = new FakeDb();
    db.seed("profiles", [profileRow(profile("owner", ownerBank)), profileRow(profile("mallory"))]);
    expect(await letterBankFor({ db, userId: "owner" })).toEqual(ownerBank);
    expect(await letterBankFor({ db, userId: "nobody" })).toEqual(NEUTRAL_LETTER_BANK);
  });

  it("ignores a stored bank that does not parse", async () => {
    const db = new FakeDb();
    db.seed("profiles", [{ ...profileRow(profile("u1")), letter_bank: { signOff: 1 } }]);
    expect(await letterBankFor({ db, userId: "u1" })).toEqual(NEUTRAL_LETTER_BANK);
  });

  it("gives a demo visitor the fictional bank, sharing none of the owner's strings", async () => {
    const db = freshVisitorDb("2026-11-19");
    const bank = await letterBankFor({ db, userId: DEMO_USER_ID });
    expect(bank).toEqual(parseLetterBank(demoBankJson));
    expectNoOwnerText(JSON.stringify(bank));
  });

  it("keeps the owner's text out of a demo visitor's drafted, edited and exported letter", async () => {
    const db = freshVisitorDb("2026-11-19");
    const bank = await letterBankFor({ db, userId: DEMO_USER_ID });
    const app = (await listApplications(db, DEMO_USER_ID)).find((a) => a.jdExtract && !a.appliedAt);
    expect(app).toBeDefined();
    const inputs = { firmDetail: "The team reviews every launch with support first.", recipient: "", teamName: "" };
    const write = async () => cannedText("cover-letter", {});

    const result = await draftCoverLetter({ db, write, bank }, DEMO_USER_ID, app!.id, inputs, "2026-11-19");
    if ("needs" in result) throw new Error("expected a drafted letter");
    expectNoOwnerText(result.text);

    await editCoverLetter({ db, bank }, DEMO_USER_ID, app!.id, result.letter.paragraphs.join("\n\n"));
    expectNoOwnerText(letterText(result.letter, bank, "Maya Okafor"));

    const out = await exportLetter({ db, files: null, bank }, DEMO_USER_ID, app!.id, "docx");
    const xml = await (await JSZip.loadAsync(out.bytes)).file("word/document.xml")!.async("string");
    expect(xml).toContain(bank.signOff);
    expectNoOwnerText(xml);
  });
});
