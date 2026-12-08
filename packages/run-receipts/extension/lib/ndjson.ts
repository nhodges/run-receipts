/** Parse NDJSON text, skipping blank and malformed lines (a stream can be cut mid-line). */
export function parseNdjson(text: string): unknown[] {
  const out: unknown[] = [];
  for (const line of text.split("\n")) {
    const t = line.trim();
    if (!t) continue;
    try {
      out.push(JSON.parse(t));
    } catch {
      // partial trailing line
    }
  }
  return out;
}
