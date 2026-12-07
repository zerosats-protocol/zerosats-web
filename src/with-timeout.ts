// Settles as `loading` does, or rejects with `message` once `timeoutMs` passes first: for on-demand chunks whose
// request may neither answer nor fail (the backup prompt body, the /notes/scan checks).
export function withTimeout<T>(loading: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), timeoutMs);
    loading.then((value) => {
      clearTimeout(timer);
      resolve(value);
    }, (error: unknown) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}
