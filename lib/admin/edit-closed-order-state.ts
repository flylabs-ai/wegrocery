export function initialOrderQuantities(lines: ReadonlyArray<{ productId: string; quantity: number }>): Record<string, number> {
  const quantities: Record<string, number> = {};
  for (const line of lines) quantities[line.productId] = line.quantity;
  return quantities;
}
