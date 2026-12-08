/** The slice of the Web Speech API the drill uses (the app's full typing is in app/app/interview/speech.ts). */
export interface RecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}
export type RecognitionCtorLike = new () => RecognitionLike;

/**
 * Dictation for the drill. Phones end recognition after a pause, so it restarts until the user
 * taps Done. Done does not read the text at once: the recognizer can still deliver final words
 * after stop(), so `finish` waits for it to end (or a short timeout) and only then returns the
 * text, with any last interim words as a fallback.
 */
export class Dictation {
  private finalText = "";
  private interim = "";
  private live = false;
  private rec: RecognitionLike | null = null;
  private ended: (() => void) | null = null;

  constructor(
    private readonly Ctor: RecognitionCtorLike,
    private readonly lang: string,
    private readonly onChange: (finalText: string, interim: string) => void,
    private readonly onBlocked: () => void,
  ) {}

  start(): void {
    this.finalText = "";
    this.interim = "";
    this.live = true;
    this.begin();
  }

  private begin(): void {
    const r = new this.Ctor();
    r.lang = this.lang;
    r.continuous = true;
    r.interimResults = true;
    r.onresult = (e) => {
      let add = "";
      let now = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) add += res[0].transcript;
        else now += res[0].transcript;
      }
      if (add) this.finalText = `${this.finalText} ${add}`.replace(/\s+/g, " ").trim();
      this.interim = now;
      this.onChange(this.finalText, this.interim);
    };
    r.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        this.live = false;
        this.onBlocked();
      }
    };
    r.onend = () => {
      if (this.live) {
        try {
          this.begin();
        } catch {
          /* already started */
        }
        return;
      }
      this.ended?.();
    };
    this.rec = r;
    r.start();
  }

  /** Stop listening and resolve with everything said, once the recognizer has delivered its last words. */
  finish(timeoutMs = 1500): Promise<string> {
    this.live = false;
    return new Promise((resolve) => {
      let done = false;
      const settle = () => {
        if (done) return;
        done = true;
        this.ended = null;
        clearTimeout(timer);
        resolve(`${this.finalText} ${this.interim}`.replace(/\s+/g, " ").trim());
      };
      const timer = setTimeout(settle, timeoutMs);
      this.ended = settle;
      try {
        this.rec?.stop();
      } catch {
        settle();
      }
      if (!this.rec) settle();
    });
  }

  /** Stop without waiting (leaving the screen). */
  cancel(): void {
    this.live = false;
    this.ended = null;
    try {
      this.rec?.stop();
    } catch {
      /* already stopped */
    }
  }
}
