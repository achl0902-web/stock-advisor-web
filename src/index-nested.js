import { treemap } from "@funnest/charts-viz";
import { sign, zero } from "./index-heat.js";

const usable = value => Number.isFinite(value) && value > 0;
const members = group => group.members ?? group.rows;

// Keep the verified parent mean intact. The feed can suppress even a
// numerically computable industry mean, so label subdivisions by count.
export function industriesOf(group) {
  const all = new Map();
  for (const row of members(group)) {
    const name = row.investment?.industry ?? row.sector;
    if (!all.has(name)) all.set(name, { name, members: [], rows: [], counts: zero(), total: 0 });
    const industry = all.get(name);
    industry.members.push(row);
    industry.total++;
    if (Number.isFinite(row.change)) {
      industry.rows.push(row);
      sign(industry.counts, row.change);
    }
  }
  return [...all.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, "ko"));
}

const valid = r => usable(r.width) && usable(r.height) && Number.isFinite(r.x) && Number.isFinite(r.y);
const frame = r => ({ x: r.x, y: r.y, w: r.width, h: r.height, weight: r.value });

// Gap-free geometry at both levels. Paint boundaries and headings as
// overlays: minimum *tap* sizes must never floor or reshape a market weight.
export function nestedLayout(groups, width, height) {
  const boxes = [];
  if (!usable(width) || !usable(height)) return boxes;
  const parents = groups.map(group => {
    const children = members(group).map(row => ({ id: row, value: row.cap }));
    return { id: { group, children }, value: children.reduce((sum, child) => sum + child.value, 0) };
  });
  for (const rect of treemap(parents, width, height)) {
    if (!valid(rect)) continue; // subpixel/underflow: still available in the list
    const { group, children } = rect.id;
    const tiles = treemap(children, rect.width, rect.height)
      .filter(valid).map(r => ({ row: r.id, ...frame(r) }));
    boxes.push({ group, tiles, ...frame(rect) });
  }
  return boxes;
}
