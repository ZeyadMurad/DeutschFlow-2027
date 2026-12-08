// Central flush registry: lets the logout flow push any PENDING cloud-sync
// snapshot to the server BEFORE the session token is discarded. Owner
// requirement: nothing the learner did may be lost on logout, app reload,
// device switch or tab close.
type SyncFlusher = () => Promise<void>;

let flusher: SyncFlusher | null = null;

export function registerSyncFlusher(fn: SyncFlusher | null): void {
  flusher = fn;
}

/** Run the registered flusher once (best effort — never throws). */
export async function flushSyncNow(): Promise<void> {
  const fn = flusher;
  if (!fn) return;
  try {
    await fn();
  } catch {
    // Offline or server unreachable — the local snapshot stays and the next
    // successful session push will include it.
  }
}
