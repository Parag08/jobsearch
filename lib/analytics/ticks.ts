/**
 * Gridline values for a count chart (the Analytics week chart): from 0 to the first multiple
 * of the step at or above `peak`, the step being the smallest 1, 2 or 5 x 10^n that needs at
 * most four steps. The top tick is the chart's ceiling, so bars and lines share one scale.
 */
const MAX_STEPS = 4;

export function niceTicks(peak: number): number[] {
  const top = Math.max(1, peak);
  let step = 1;
  for (let pow = 1; ; pow *= 10) {
    const found = [1, 2, 5].map((m) => m * pow).find((s) => Math.ceil(top / s) <= MAX_STEPS);
    if (found) {
      step = found;
      break;
    }
  }
  const steps = Math.ceil(top / step);
  return Array.from({ length: steps + 1 }, (_, i) => i * step);
}
