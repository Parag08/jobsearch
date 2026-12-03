import type { TokenLedgerEntry } from "../types";

/** Days of the ledger the usage section adds up. */
export const USAGE_DAYS = 30;

export interface UsageLine {
  name: string;
  calls: number;
  tokens: number;
}

export interface UsageSummary {
  days: number;
  total: { calls: number; tokensIn: number; tokensOut: number };
  /** Tokens (in + out) logged today. */
  today: number;
  byModule: UsageLine[];
  byModel: UsageLine[];
}

/** First day (YYYY-MM-DD) of the window ending `today`. */
export function usageFrom(today: string, days = USAGE_DAYS): string {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - (days - 1));
  return d.toISOString().slice(0, 10);
}

/** What the token ledger says the app's own AI calls used over the last `USAGE_DAYS` days. Counts, not a bill. */
export function usageSummary(ledger: TokenLedgerEntry[], today: string): UsageSummary {
  const from = usageFrom(today);
  const total = { calls: 0, tokensIn: 0, tokensOut: 0 };
  let todayTokens = 0;
  const group = (key: (e: TokenLedgerEntry) => string) => {
    const m = new Map<string, UsageLine>();
    return {
      add(e: TokenLedgerEntry) {
        const line = m.get(key(e)) ?? { name: key(e), calls: 0, tokens: 0 };
        line.calls += 1;
        line.tokens += e.tokensIn + e.tokensOut;
        m.set(key(e), line);
      },
      lines: () => [...m.values()].sort((a, b) => b.tokens - a.tokens || a.name.localeCompare(b.name)),
    };
  };
  const byModule = group((e) => e.module);
  const byModel = group((e) => e.model);
  for (const e of ledger) {
    const day = e.date.slice(0, 10);
    if (day < from || day > today) continue;
    total.calls += 1;
    total.tokensIn += e.tokensIn;
    total.tokensOut += e.tokensOut;
    if (day === today) todayTokens += e.tokensIn + e.tokensOut;
    byModule.add(e);
    byModel.add(e);
  }
  return { days: USAGE_DAYS, total, today: todayTokens, byModule: byModule.lines(), byModel: byModel.lines() };
}
