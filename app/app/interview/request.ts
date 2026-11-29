/** Connection failure must keep the editor and its pending answer available for retry. */
export async function interviewRequest<T extends { error?: string }>(promise: Promise<T>): Promise<T> {
  try { return await promise; }
  catch { return { error: "Connection lost. Your answer is still here; retry when you’re connected." } as T; }
}
