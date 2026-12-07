/** Poll public status only after the previous read settles, so slow nodes never stack requests. */
export function startStatusPolling<T>(
  load: () => Promise<T>,
  onSuccess: (value: T) => void,
  onError: (error: unknown) => void,
  intervalMs = 15_000,
): () => void {
  let active = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const poll = async () => {
    try {
      const value = await load();
      if (active) onSuccess(value);
    } catch (error) {
      if (active) onError(error);
    } finally {
      if (active) timer = setTimeout(() => { void poll(); }, intervalMs);
    }
  };
  void poll();
  return () => {
    active = false;
    if (timer !== undefined) clearTimeout(timer);
  };
}
