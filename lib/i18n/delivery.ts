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
  },
  es: {
    adjusted: "Pedido actualizado tras la entrega",
    undone: "Ajuste de entrega anulado",
    credit: (amount) => `Hemos abonado ${amount} en tu saldo.`,
    charge: (amount) => `Hemos cargado ${amount} a tu saldo.`,
    noChange: "Tu saldo sigue igual.",
    total: (amount) => `El nuevo total del pedido es ${amount}.`,
  },
  fr: {
    adjusted: "Commande mise à jour après la livraison",
    undone: "Ajustement de livraison annulé",
    credit: (amount) => `Nous avons crédité ${amount} sur votre solde.`,
    charge: (amount) => `Nous avons débité ${amount} de votre solde.`,
    noChange: "Votre solde reste le même.",
    total: (amount) => `Le nouveau total de la commande est de ${amount}.`,
  },
};

const copy = translations[brand.locale] ?? it;

export function deliveryNote(undo: boolean): string {
  return undo ? copy.undone : copy.adjusted;
}

export function deliveryNotice(undo: boolean, deltaCents: number, orderTotalCents: number) {
  const amount = formatMoney(Math.abs(deltaCents) / 100);
  const balance = deltaCents > 0 ? copy.credit(amount) : deltaCents < 0 ? copy.charge(amount) : copy.noChange;
  return {
    title: deliveryNote(undo),
    body: `${balance} ${copy.total(formatMoney(orderTotalCents / 100))}`,
  };
}
