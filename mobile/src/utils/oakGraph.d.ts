import type { RelativeProfile } from "../api/client";
import type { Graph } from "./FamilyOak";

type Group = { id: string; level: number; members: RelativeProfile[] };
export function buildOak(graph: Graph & { root_id: number }, oakRows?: unknown): {
  root: Group;
  ordered: Group[];
  byPerson: Map<string, Group>;
};
export function oakColumns(ordered: Group[], folded: Set<string>, pitch: number, gap: number): {
  centers: Map<Group, number>;
  rows: Map<number, Group[]>;
};
