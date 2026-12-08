import { describe, expect, it, vi } from "vitest";
import { Dictation, type RecognitionLike } from "./dictation";

class FakeRec implements RecognitionLike {
  static all: FakeRec[] = [];
  lang = "";
  continuous = false;
  interimResults = false;
  onresult: RecognitionLike["onresult"] = null;
  onerror: ((e: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  stopped = false;
  constructor() {
    FakeRec.all.push(this);
  }
  start() {}
  stop() {
    this.stopped = true;
  }
  say(text: string, isFinal: boolean) {
    this.onresult?.({ resultIndex: 0, results: [{ isFinal, 0: { transcript: text } }] });
  }
}

const make = () => {
  FakeRec.all = [];
  return new Dictation(FakeRec, "en-US", () => undefined, () => undefined);
};

describe("drill dictation", () => {
  it("keeps final words delivered between Done and the end of recognition", async () => {
    const d = make();
    d.start();
    const r = FakeRec.all[0];
    r.say("We cut delays", true);
    const text = d.finish();
    expect(r.stopped).toBe(true);
    r.say(" by ten days", true);
    r.onend?.();
    expect(await text).toBe("We cut delays by ten days");
  });

  it("falls back to the last interim words when no final result arrives", async () => {
    const d = make();
    d.start();
    const r = FakeRec.all[0];
    r.say("We cut delays", true);
    r.say("by ten", false);
    const text = d.finish();
    r.onend?.();
    expect(await text).toBe("We cut delays by ten");
  });

  it("restarts after a phone pause, but not after Done", async () => {
    const d = make();
    d.start();
    FakeRec.all[0].onend?.();
    expect(FakeRec.all).toHaveLength(2);
    const text = d.finish();
    FakeRec.all[1].onend?.();
    await text;
    expect(FakeRec.all).toHaveLength(2);
  });

  it("does not wait forever when the recognizer never ends", async () => {
    vi.useFakeTimers();
    const d = make();
    d.start();
    FakeRec.all[0].say("Hello there", true);
    const text = d.finish(1500);
    vi.advanceTimersByTime(1500);
    expect(await text).toBe("Hello there");
    vi.useRealTimers();
  });
});
