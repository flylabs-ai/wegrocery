"use client";

import { useUnsavedChanges } from "@/lib/pwa/use-unsaved-changes";

import { useTransition } from "react";
import { toast } from "@/components/app-ui/toast";
import { startBalancePayment } from "@/lib/actions/balance-payment";
import { t } from "@/lib/i18n";
import { Button } from "@/components/ui/button";

// The amount is shown, never sent: the server computes what is due.
export function PayBalanceButton({ amountLabel }: { amountLabel: string }) {
  const [isPending, startTransition] = useTransition();
  useUnsavedChanges(isPending);

  function handlePay() {
    startTransition(async () => {
      const result = await startBalancePayment();
      if (result.status === "error") {
        toast.error(result.error);
        return;
      }
      window.location.assign(result.url);
    });
  }

  return (
    <Button
      type="button"
      onClick={handlePay}
      disabled={isPending}
      variant="destructive" block
    >
      {isPending ? t.order.pay.redirecting : t.balance.payNow(amountLabel)}
    </Button>
  );
}
