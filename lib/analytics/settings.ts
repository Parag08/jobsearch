/**
 * When an open application counts as "no reply" on the Analytics tab (ANALYTICS_NO_REPLY_DAYS,
 * see .env.example; a Setting). Days since its last move. Unset = undefined: open applications
 * are all "waiting", never a made-up threshold. A value present but unusable is an error.
 */
export function noReplyDaysFromEnv(env: Record<string, string | undefined>): number | undefined {
  const raw = env.ANALYTICS_NO_REPLY_DAYS;
  if (!raw) return undefined;
  const days = Number(raw);
  if (!Number.isInteger(days) || days < 1) {
    throw new Error(`ANALYTICS_NO_REPLY_DAYS must be a whole number >= 1, got "${raw}"`);
  }
  return days;
}
