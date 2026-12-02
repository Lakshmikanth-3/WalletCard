// Rule-based score -> limit tiers (PRD §9.5). Amounts in whole USD₮.
const TIERS = [
  { onTime: 0, limit: 5 },
  { onTime: 2, limit: 15 },
  { onTime: 5, limit: 30 },
];
function limitFor(onTime) {
  let l = TIERS[0].limit;
  for (const t of TIERS) if (onTime >= t.onTime) l = t.limit;
  return l;
}
module.exports = { limitFor, TIERS };
