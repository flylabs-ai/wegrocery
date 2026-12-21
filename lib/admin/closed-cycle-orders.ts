export function normalizeCycleOrderDetails<TOrder, TShipping>(data: {
  orders?: TOrder[] | null;
  shipping?: TShipping[] | null;
  handling?: TShipping[] | null;
}): { orders: TOrder[]; shipping: TShipping[]; handling: TShipping[] } {
  return {
    orders: data.orders ?? [],
    shipping: data.shipping ?? [],
    handling: data.handling ?? [],
  };
}
