/** Underground places, drawn as text. STUB — the data owner fills DUNGEONS. Legend in logic/dungeon.ts. */
export interface DungeonDef {
  id: string;
  name: string;
  theme: 'crypt' | 'sunken' | 'frost' | 'barrow';
  /** enemy level */
  level: number;
  /** rows of equal length */
  layout: string[];
  /** digit in the layout -> enemy ids spawned around that cell */
  groups: Record<string, string[]>;
  reward?: { relic?: string; table?: string; gold?: [number, number] };
}

export const DUNGEONS: DungeonDef[] = [];
