import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDb } from "../repos/fake-db";
import { getWorkspace } from "@/lib/db";
import { POST } from "@/app/api/tts/route";

vi.mock("@/lib/db", () => ({ getWorkspace: vi.fn() }));

const LIMIT = 3;
const upstream = vi.fn();
let db: FakeDb;

const say = (text = "Tell me about a time you led a team.") =>
  POST(new Request("http://localhost/api/tts", { method: "POST", body: JSON.stringify({ text }), headers: { "content-type": "application/json" } }));

beforeEach(() => {
  db = new FakeDb();
  vi.mocked(getWorkspace).mockResolvedValue({ db, userId: "user-1", mode: "live", cannedAi: false } as unknown as Awaited<ReturnType<typeof getWorkspace>>);
  for (const [k, v] of Object.entries({
    ELEVENLABS_API_KEY: "k",
    ELEVENLABS_VOICE_ID: "voice",
    ELEVENLABS_MODEL_ID: "model",
    ELEVENLABS_OUTPUT_FORMAT: "mp3_44100_128",
    ELEVENLABS_MAX_CHARS: "500",
    AI_CALL_LIMIT: String(LIMIT),
    AI_CALL_WINDOW_SECONDS: "3600",
  })) vi.stubEnv(k, v);
  upstream.mockReset();
  upstream.mockImplementation(async () => new Response("audio", { headers: { "content-type": "audio/mpeg" } }));
  vi.stubGlobal("fetch", upstream);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("POST /api/tts and the AI call limit", () => {
  it("takes one call per spoken line and answers 429 past AI_CALL_LIMIT without reaching ElevenLabs", async () => {
    for (let i = 0; i < LIMIT; i++) expect((await say()).status).toBe(200);
    expect(upstream).toHaveBeenCalledTimes(LIMIT);

    const refused = await say();
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(upstream).toHaveBeenCalledTimes(LIMIT);
  });

  it("follows the deployment-wide AI_CALL_LIMIT from process.env", async () => {
    vi.stubEnv("AI_CALL_LIMIT", "1");
    expect((await say()).status).toBe(200);
    expect((await say()).status).toBe(429);
    expect(upstream).toHaveBeenCalledTimes(1);
  });

  it("does not spend a call on text it refuses", async () => {
    for (let i = 0; i < LIMIT + 2; i++) expect((await say("")).status).toBe(400);
    expect((await say()).status).toBe(200);
    expect(upstream).toHaveBeenCalledTimes(1);
  });

  it("keeps the demo on the browser voice without taking a call", async () => {
    vi.mocked(getWorkspace).mockResolvedValue({ db, userId: "demo", mode: "demo", cannedAi: true } as unknown as Awaited<ReturnType<typeof getWorkspace>>);
    expect((await say()).status).toBe(501);
    expect(upstream).not.toHaveBeenCalled();
  });
});
