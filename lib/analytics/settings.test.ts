import { describe, it, expect } from "vitest";
import { noReplyDaysFromEnv } from "./settings";

describe("noReplyDaysFromEnv", () => {
  it("reads a whole number of days, and leaves it unset rather than guessing", () => {
    expect(noReplyDaysFromEnv({ ANALYTICS_NO_REPLY_DAYS: "30" })).toBe(30);
    expect(noReplyDaysFromEnv({})).toBeUndefined();
    expect(noReplyDaysFromEnv({ ANALYTICS_NO_REPLY_DAYS: "" })).toBeUndefined();
  });

  it("refuses a value it cannot use", () => {
    expect(() => noReplyDaysFromEnv({ ANALYTICS_NO_REPLY_DAYS: "0" })).toThrow(/ANALYTICS_NO_REPLY_DAYS/);
    expect(() => noReplyDaysFromEnv({ ANALYTICS_NO_REPLY_DAYS: "2.5" })).toThrow(/whole number/);
  });
});
