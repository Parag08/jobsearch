import { describe, it, expect } from "vitest";
import { FakeDb } from "./fake-db";
import { getUserSettings } from "./user-settings";
import { saveSettingsSection } from "../services/settings";

describe("user settings repo", () => {
  it("is empty until saved, then reads updated and cleared overrides per user", async () => {
    const db = new FakeDb();
    expect(await getUserSettings(db, "u1")).toEqual({});
    await saveSettingsSection(db, "u1", "interview", { INTERVIEW_TURN_SILENCE_MS: "3000" }, {});
    await saveSettingsSection(db, "u1", "goals", { HOME_GOAL_APPLY: "5" }, {});
    expect(await getUserSettings(db, "u1")).toEqual({ INTERVIEW_TURN_SILENCE_MS: "3000", HOME_GOAL_APPLY: "5" });
    await saveSettingsSection(db, "u1", "interview", { INTERVIEW_TURN_SILENCE_MS: "2500" }, {});
    await saveSettingsSection(db, "u1", "goals", { HOME_GOAL_APPLY: "" }, {});
    expect(await getUserSettings(db, "u1")).toEqual({ INTERVIEW_TURN_SILENCE_MS: "2500" });
    expect(await getUserSettings(db, "u2")).toEqual({});
    expect(db.rows("user_settings")).toHaveLength(1);
  });
});
