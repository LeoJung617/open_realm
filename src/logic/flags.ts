/** Story flags may be a Set (runtime), a Record (legacy) or a string[] (save file). */
export type Flags = Set<string> | Record<string, boolean> | readonly string[];

export function hasFlag(flags: Flags, name: string): boolean {
  if (flags instanceof Set) return flags.has(name);
  if (Array.isArray(flags)) return flags.includes(name);
  return !!(flags as Record<string, boolean>)[name];
}
