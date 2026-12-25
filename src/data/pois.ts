/** 탐험 지점: small places worth finding between the big locations. STUB — the data owner fills POIS. */
export type PoiType =
  | 'barrow' | 'crypt' | 'stones' | 'shrine' | 'farm_ruin' | 'gallows' | 'camp' | 'wreck' | 'grave'
  | 'statue' | 'tower_ruin' | 'cave' | 'chapel' | 'battlefield' | 'hermit' | 'well';

export interface PoiDef {
  id: string;
  type: PoiType;
  name: string;
  x: number; z: number;
  /** radians */
  rot?: number;
  /** shows on the map once the wanderer has been within 30 m */
  discoverable?: boolean;
  /** id in data/dungeons when this place is an entrance */
  dungeon?: string;
}

export const POIS: PoiDef[] = [];
