/** Test ranges. Add a row here and a builder in arena.ts to grow the list. */
export type MapId = "grounds" | "metal";

export type TestMap = {
  id: MapId;
  name: string;
  blurb: string;
};

export const TEST_MAPS: TestMap[] = [
  {
    id: "grounds",
    name: "Proving Grounds",
    blurb: "The open pad. Crates, jumps, and a long sightline.",
  },
  {
    id: "metal",
    name: "Metal Arena",
    blurb: "A closed box. Metal walls bounce shells. Cover stops them.",
  },
];

const KEY = "bolt-hull-map";

export function mapById(id: string): TestMap {
  return TEST_MAPS.find((map) => map.id === id) ?? TEST_MAPS[0]!;
}

export function loadMapId(): MapId {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw && TEST_MAPS.some((map) => map.id === raw)) return raw as MapId;
  } catch {
    /* private mode */
  }
  return "grounds";
}

export function saveMapId(id: MapId): void {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* private mode */
  }
}
