import { expect, it } from "vitest";
import { t } from "@/lib/i18n";
import { shortNames } from "./short-names";

const labels = (...names: string[]) => [...shortNames(names.map((fullName, i) => ({ memberId: `m${i}`, fullName }))).values()];

it("keeps the first name alone, and numbers it when it is shared", () => {
  expect(labels("Anna Rossi", "Marco Galli", "anna  Bianchi", "Zoé Verdi")).toEqual(["Anna 1", "Marco", "anna 2", "Zoé"]);
  expect(labels("Zoé Verdi", "Zoe Neri")).toEqual(["Zoé 1", "Zoe 2"]);
});

it("keeps a person's number when someone else joins", () => {
  expect(labels("Anna Rossi", "Anna Bianchi", "Anna Neri").slice(0, 2)).toEqual(labels("Anna Rossi", "Anna Bianchi"));
});

it("never uses an email address as a name", () => {
  expect(labels("anna@example.com", "")).toEqual([`${t.csv.columnMember} 1`, `${t.csv.columnMember} 2`]);
});
