/** Per-tank multipliers on the stock arena numbers. 1 is the default hull. */
export type TankMods = {
  speed: number;
  boost: number;
  armor: number;
  /** Reload time. Above 1 is a slower gun. */
  reload: number;
  damage: number;
  jump: number;
};

export type TankDef = {
  id: string;
  name: string;
  /** Null keeps the stock olive paint. */
  color: number | null;
  price: number;
  mods: TankMods;
};

export const KILL_PAY = 25;

export const TANKS: TankDef[] = [
  {
    id: "bolt",
    name: "Bolt",
    color: null,
    price: 0,
    mods: { speed: 1, boost: 1, armor: 1, reload: 1, damage: 1, jump: 1 },
  },
  {
    id: "ember",
    name: "Ember",
    color: 0xd24a32,
    price: 100,
    mods: { speed: 1.2, boost: 1.3, armor: 0.7, reload: 1.45, damage: 0.85, jump: 1.1 },
  },
];

export type Garage = {
  money: number;
  owned: string[];
  equipped: string;
};

const KEY = "bolt-hull-garage";

export function tankById(id: string): TankDef {
  return TANKS.find((tank) => tank.id === id) ?? TANKS[0]!;
}

export function loadGarage(): Garage {
  const fresh = (): Garage => ({ money: 0, owned: ["bolt"], equipped: "bolt" });
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return fresh();
    const data = JSON.parse(raw) as Partial<Garage>;
    const owned = Array.isArray(data.owned) ? data.owned.filter((id) => TANKS.some((tank) => tank.id === id)) : ["bolt"];
    if (!owned.includes("bolt")) owned.unshift("bolt");
    const equipped = typeof data.equipped === "string" && owned.includes(data.equipped) ? data.equipped : "bolt";
    const money = typeof data.money === "number" && Number.isFinite(data.money) ? Math.max(0, Math.floor(data.money)) : 0;
    return { money, owned, equipped };
  } catch {
    return fresh();
  }
}

export function saveGarage(garage: Garage): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(garage));
  } catch {
    /* private mode */
  }
}
