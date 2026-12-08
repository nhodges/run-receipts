/** Count added / removed lines between two texts (LCS over lines, Myers-free but bounded). */
/** Returns undefined when the inputs are too large to diff exactly; callers then show no count rather than a guess. */
export function lineDiff(before: string, after: string): { added: number; removed: number } | undefined {
  const a = splitLines(before);
  const b = splitLines(after);
  // Trim common prefix/suffix so the quadratic part stays small for typical edits.
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const x = a.slice(start, endA);
  const y = b.slice(start, endB);
  if (x.length === 0 || y.length === 0) return { added: y.length, removed: x.length };
  if (x.length * y.length > 4_000_000) return undefined;
  let prev = new Uint32Array(y.length + 1);
  let cur = new Uint32Array(y.length + 1);
  for (let i = 1; i <= x.length; i++) {
    for (let j = 1; j <= y.length; j++) {
      cur[j] = x[i - 1] === y[j - 1] ? prev[j - 1]! + 1 : Math.max(prev[j]!, cur[j - 1]!);
    }
    [prev, cur] = [cur, prev];
  }
  const common = prev[y.length]!;
  return { added: y.length - common, removed: x.length - common };
}

export function splitLines(text: string): string[] {
  if (text === "") return [];
  const lines = text.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
}
