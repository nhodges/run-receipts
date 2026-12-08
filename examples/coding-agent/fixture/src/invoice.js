// Invoice totals for the billing service.
export function subtotal(lines) {
  return lines.reduce((sum, line) => sum + line.price * line.qty, 0);
}

export function total(lines, { taxRate = 0 } = {}) {
  const net = subtotal(lines);
  return Number((net + net * taxRate).toFixed(2));
}
