export function heatChange(change) {
  if (!Number.isFinite(change)) return "미확인";
  if (!change) return "0.00%";
  const magnitude = Math.abs(change);
  // Preserve the direction of genuine sub-basis-point moves, never ±0.00%.
  return (change > 0 ? "+" : "−") + (magnitude < .005 ? magnitude.toPrecision(2) : magnitude.toFixed(2)) + "%";
}
