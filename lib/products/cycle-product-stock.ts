export function applyCycleProductStock<T extends { productId: string; sold?: number }>(
  products: T[],
  stock: { enabled: boolean; sold: Record<string, number> },
): T[] {
  return stock.enabled ? products.map((product) => ({ ...product, sold: stock.sold[product.productId] ?? 0 })) : products;
}
