export function formatAmount(value, currency = "EUR") {
  return `${currency} ${parseFloat(value).toFixed(2)}`;
}
