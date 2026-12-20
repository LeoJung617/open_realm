// Tiny typed event bus.
type Handler = (payload: any) => void;
const handlers = new Map<string, Set<Handler>>();

export const bus = {
  on(name: string, h: Handler) {
    if (!handlers.has(name)) handlers.set(name, new Set());
    handlers.get(name)!.add(h);
    return () => handlers.get(name)!.delete(h);
  },
  emit(name: string, payload?: any) {
    const s = handlers.get(name);
    if (s) for (const h of [...s]) h(payload);
  },
};
