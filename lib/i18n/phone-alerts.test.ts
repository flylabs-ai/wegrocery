import { expect, it } from "vitest";
import { it as italian } from "./it";
import { en } from "./en";
import { es } from "./es";
import { fr } from "./fr";

it.each([
  [italian, "importi", "saldo", "pagamenti"],
  [en, "amounts", "balance", "payments"],
  [es, "importes", "saldo", "pagos"],
  [fr, "montants", "solde", "paiements"],
] as const)("explains lock-screen details and payment alerts before linking ($#)", (copy, amounts, balance, payments) => {
  const { settings, push } = copy.notifications;
  expect(settings.phoneHint).toContain(push.showDetails);
  expect(settings.phoneHint).toContain(amounts);
  for (const word of [amounts, balance, payments]) expect(copy.pushInvite.body).toContain(word);
});
