export function supplierEmailFormValues(defaults: {
  to: string;
  from: string;
  cc: readonly string[];
  subject: string;
}): { to: string; from: string; cc: string; subject: string } {
  return { to: defaults.to, from: defaults.from, cc: defaults.cc.join(", "), subject: defaults.subject };
}
