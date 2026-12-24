import { brand } from "@/lib/brand";
import type { Locale } from "@/lib/brand/types";
import { formatMoney } from "@/lib/i18n/format";

const it = {
  adjusted: "Ordine aggiornato dopo la consegna",
  undone: "Rettifica della consegna annullata",
  credit: (amount: string) => `Abbiamo accreditato ${amount} sul tuo saldo.`,
  charge: (amount: string) => `Abbiamo addebitato ${amount} sul tuo saldo.`,
  noChange: "Il saldo non cambia.",
  total: (amount: string) => `Il nuovo totale dell’ordine è ${amount}.`,
  weighed: "Ordine aggiornato con le pesate",
  lower: (amount: string) => `Il costo scende di ${amount}.`,
  higher: (amount: string) => `Il costo sale di ${amount}.`,
  atSettlement: "La differenza si regola quando il gruppo chiude i conti.",
};

const translations: Record<Locale, typeof it> = {
  it,
  en: {
    adjusted: "Order updated after delivery",
    undone: "Delivery adjustment undone",
    credit: (amount) => `We credited ${amount} to your balance.`,
    charge: (amount) => `We charged ${amount} to your balance.`,
    noChange: "Your balance stays the same.",
    total: (amount) => `Your new order total is ${amount}.`,
    weighed: "Order updated with the real weights",
    lower: (amount) => `The cost goes down by ${amount}.`,
    higher: (amount) => `The cost goes up by ${amount}.`,
    atSettlement: "The difference is settled when the group closes the accounts.",
  },
  es: {
    adjusted: "Pedido actualizado tras la entrega",
    undone: "Ajuste de entrega anulado",
    credit: (amount) => `Hemos abonado ${amount} en tu saldo.`,
    charge: (amount) => `Hemos cargado ${amount} a tu saldo.`,
    noChange: "Tu saldo sigue igual.",
    total: (amount) => `El nuevo total del pedido es ${amount}.`,
    weighed: "Pedido actualizado con los pesos reales",
    lower: (amount) => `El coste baja ${amount}.`,
    higher: (amount) => `El coste sube ${amount}.`,
    atSettlement: "La diferencia se ajusta cuando el grupo cierra las cuentas.",
  },
  fr: {
    adjusted: "Commande mise à jour après la livraison",
    undone: "Ajustement de livraison annulé",
    credit: (amount) => `Nous avons crédité ${amount} sur votre solde.`,
    charge: (amount) => `Nous avons débité ${amount} de votre solde.`,
    noChange: "Votre solde reste le même.",
    total: (amount) => `Le nouveau total de la commande est de ${amount}.`,
    weighed: "Commande mise à jour avec les poids réels",
    lower: (amount) => `Le coût baisse de ${amount}.`,
    higher: (amount) => `Le coût augmente de ${amount}.`,
    atSettlement: "La différence est réglée quand le groupe clôture les comptes.",
  },
};

const copy = translations[brand.locale] ?? it;

type DeliveryKind = "adjusted" | "weighed" | "undone";

export function deliveryNote(kind: DeliveryKind): string {
  return copy[kind];
}

export function deliveryNotice({
  kind,
  card = false,
  deltaCents,
  orderTotalCents,
}: {
  kind: DeliveryKind;
  /** A card cycle: the difference waits for "Chiudi i conti", nothing moves on the balance. */
  card?: boolean;
  deltaCents: number;
  orderTotalCents: number;
}) {
  const amount = formatMoney(Math.abs(deltaCents) / 100);
  const [credit, charge] = card ? [copy.lower, copy.higher] : [copy.credit, copy.charge];
  const change = deltaCents > 0 ? credit(amount) : deltaCents < 0 ? charge(amount) : copy.noChange;
  return {
    title: copy[kind],
    body: [change, copy.total(formatMoney(orderTotalCents / 100)), card && deltaCents !== 0 ? copy.atSettlement : ""]
      .filter(Boolean)
      .join(" "),
  };
}
