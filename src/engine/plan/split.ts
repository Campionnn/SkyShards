import { snapToInteger } from "../../services/fusionMath";

/**
 * Splits the whole number `total` into whole shares proportional to `weights`
 * (largest-remainder / Hamilton): every share is the floor of its exact share, and the
 * units left over go to the largest fractional parts, ties to the lower index. The
 * shares always sum to `total`. With no weight at all, the shares are equal.
 */
export const largestRemainder = (total: number, weights: readonly number[]): number[] => {
  const count = weights.length;
  if (count === 0 || total === 0) return weights.map(() => 0);
  const weightSum = weights.reduce((sum, weight) => sum + weight, 0);
  const exact = weights.map((weight) => (weightSum > 0 ? (total * weight) / weightSum : total / count));
  const shares = exact.map((share) => Math.floor(snapToInteger(share)));
  let left = total - shares.reduce((sum, share) => sum + share, 0);
  if (left === 0) return shares;

  const byRemainder = exact
    .map((share, index) => ({ index, remainder: share - shares[index] }))
    .filter(({ index }) => weightSum === 0 || weights[index] > 0)
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (let i = 0; left > 0; i = (i + 1) % byRemainder.length, left--) shares[byRemainder[i].index]++;
  return shares;
};
