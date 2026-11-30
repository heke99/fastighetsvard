type Update = { pending: boolean; favorite?: boolean; error?: string };
type Listener = (update: Update) => void;

/** One in-flight operation per listing in this browser bundle. No account data
 * is persisted across reloads, and completed results do not replace fresh
 * server props on later navigation. Late mounts receive the active receipt. */
export function createFavoriteUpdates() {
  const active = new Map<string, Update>();
  const listeners = new Map<string, Set<Listener>>();
  function emit(id: string, value: Update) {
    for (const listener of listeners.get(id) ?? []) listener(value);
  }
  return {
    subscribe(id: string, listener: Listener) {
      const group = listeners.get(id) ?? new Set<Listener>();
      group.add(listener); listeners.set(id, group);
      listener(active.get(id) ?? { pending: false });
      return () => { group.delete(listener); if (!group.size) listeners.delete(id); };
    },
    begin(id: string) {
      if (active.has(id)) return false;
      const update = { pending: true };
      active.set(id, update); emit(id, update); return true;
    },
    resolve(id: string, favorite: boolean) {
      if (!active.has(id)) return;
      const update = { pending: true, favorite };
      active.set(id, update); emit(id, update);
    },
    fail(id: string,error: string) {
      if (!active.has(id)) return;
      const update = {pending:true,error};
      active.set(id,update);emit(id,update);
    },
    end(id: string) {
      if (!active.has(id)) return;
      const result = active.get(id);
      active.delete(id);
      emit(id, { ...result, pending: false });
    },
  };
}

export const favoriteUpdates = createFavoriteUpdates();
