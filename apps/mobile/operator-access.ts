// Authorizations are read only. A late response must never unlock a newer session.
export function operatorAccess<T>(
  read: () => Promise<T>,
  publish: (state: "locked" | "failed" | "ready", grants?: T) => void,
) {
  let active = false;
  let disposed = false;
  let generation = 0;
  let loading = false;
  async function refresh() {
    if (!active || disposed || loading) return;
    loading = true;
    const request = ++generation;
    publish("locked");
    try {
      const grants = await read();
      if (generation === request) publish("ready", grants);
    } catch {
      if (generation === request) publish("failed");
    } finally {
      if (generation === request) loading = false;
    }
  }
  return {
    refresh,
    change(next: boolean) {
      if (disposed || next === active) return;
      active = next;
      if (active) void refresh();
      else {
        generation++;
        loading = false;
        publish("locked");
      }
    },
    dispose() {
      disposed = true;
      generation++;
    },
  };
}
