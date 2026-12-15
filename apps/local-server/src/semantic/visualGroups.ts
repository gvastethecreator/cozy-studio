// Visual groups of imported references from their SigLIP 2 vectors. The method and its numbers were
// measured on real Libraries: do not retune them without a new measurement.
const D = 768;
const TIGHT = 0.65;
const LEVEL = 0.5;
const MIN_GROUP = 3;

// The average of the vectors of 987 style cards (768 little-endian doubles). Taking it away first
// leaves what tells two images apart instead of what every image has in common.
const FIXED_MEAN = new Float64Array(
  Uint8Array.from(
    atob(
      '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',
    ),
    (char) => char.charCodeAt(0),
  ).buffer,
);

/**
 * Groups of 3 or more rows that look alike, biggest first. `vectors` holds `n` rows of
 * 768 L2-normalized floats in a fixed order (oldest first); the result lists row numbers.
 */
export function groupVisually(vectors: Float32Array, n: number): number[][] {
  const V = new Float32Array(n * D);
  for (let i = 0; i < n; i++) {
    let norm = 0;
    for (let d = 0; d < D; d++) {
      const value = vectors[i * D + d] - FIXED_MEAN[d];
      V[i * D + d] = value;
      norm += value * value;
    }
    norm = Math.sqrt(norm) || 1;
    for (let d = 0; d < D; d++) V[i * D + d] /= norm;
  }
  // 1. Tight ordered pass: join the group with the nearest centre at 0.65 or more, or start one.
  const sums: Float64Array[] = [];
  const size: number[] = [];
  const centers: Float32Array[] = [];
  const of = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    let best = -1;
    let score = -2;
    for (let g = 0; g < centers.length; g++) {
      let s = 0;
      for (let d = 0; d < D; d++) s += centers[g][d] * V[i * D + d];
      if (s > score) {
        score = s;
        best = g;
      }
    }
    if (best < 0 || score < TIGHT) {
      best = sums.length;
      sums.push(new Float64Array(D));
      size.push(0);
      centers.push(new Float32Array(D));
    }
    of[i] = best;
    size[best]++;
    let norm = 0;
    for (let d = 0; d < D; d++) {
      sums[best][d] += V[i * D + d];
      norm += sums[best][d] ** 2;
    }
    norm = Math.sqrt(norm) || 1;
    for (let d = 0; d < D; d++) centers[best][d] = sums[best][d] / norm;
  }
  // 2. Average linkage over those groups: merge the closest pair until the average is under 0.50.
  const k = sums.length;
  const S = new Float32Array(k * k);
  const live = new Uint8Array(k).fill(1);
  const parent = Int32Array.from({ length: k }, (_, i) => i);
  for (let a = 0; a < k; a++) {
    for (let b = a + 1; b < k; b++) {
      let s = 0;
      for (let d = 0; d < D; d++) s += (sums[a][d] / size[a]) * (sums[b][d] / size[b]);
      S[a * k + b] = S[b * k + a] = s;
    }
  }
  for (;;) {
    let x = -1;
    let y = -1;
    let s = -2;
    for (let a = 0; a < k; a++) {
      if (!live[a]) continue;
      for (let b = a + 1; b < k; b++) {
        if (live[b] && S[a * k + b] > s) {
          s = S[a * k + b];
          x = a;
          y = b;
        }
      }
    }
    if (x < 0 || s < LEVEL) break;
    for (let j = 0; j < k; j++) {
      if (live[j] && j !== x && j !== y)
        S[x * k + j] = S[j * k + x] =
          (S[x * k + j] * size[x] + S[y * k + j] * size[y]) / (size[x] + size[y]);
    }
    size[x] += size[y];
    live[y] = 0;
    parent[y] = x;
  }
  const groups = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    let g = of[i];
    while (parent[g] !== g) g = parent[g];
    const rows = groups.get(g);
    if (rows) rows.push(i);
    else groups.set(g, [i]);
  }
  return [...groups.values()]
    .filter((rows) => rows.length >= MIN_GROUP)
    .sort((a, b) => b.length - a.length || a[0] - b[0]);
}
