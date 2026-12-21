"use client";

import { useTransition } from "react";
import { toast } from "@/components/app-ui/toast";
import { Button } from "@/components/ui/button";
import { adminRetryFailedRefund, adminRetryRequestedRefunds } from "@/lib/actions/admin";
import { t } from "@/lib/i18n";

// Shown in Cassa while refunds the app asked for are still waiting for
// Stripe: the app has no scheduler, so an admin sends them again.
export function PendingRefundsNotice({ count }: { count: number }) {
  const [isPending, startTransition] = useTransition();

  function retry() {
    startTransition(async () => {
      const result = await adminRetryRequestedRefunds();
      if ("error" in result) {
        toast.error(result.error);
        return;
      }
      toast.success(t.admin.treasury.pendingRefundsResult(result.sent, result.failed, result.waiting));
    });
  }

  return (
    <div className="rounded-xl border border-destructive/30 bg-danger-bg p-4">
      <p className="text-[13px] font-bold text-destructive">{t.admin.treasury.pendingRefundsTitle(count)}</p>
      <p className="mt-1 text-[12px] text-foreground">{t.admin.treasury.pendingRefundsHint}</p>
      <button
        type="button"
        onClick={retry}
        disabled={isPending}
        className="mt-3 rounded-full bg-danger px-4 py-2 text-[13px] font-bold text-danger-foreground disabled:opacity-40"
      >
        {isPending ? t.admin.treasury.pendingRefundsRetrying : t.admin.treasury.pendingRefundsRetry}
      </button>
    </div>
  );
}

export function FailedRefundRetry({ id }: { id: string }) {
  const [busy, start] = useTransition();
  return (
    <Button
      disabled={busy}
      onClick={() =>
        start(async () => {
          const result = await adminRetryFailedRefund(id);
          if (result.error) return void toast.error(result.error);
          const copy = t.admin.treasury;
          if (result.outcome === "sent") toast.success(copy.retrySent);
          else if (result.outcome === "failed") toast.error(copy.retryDeclined(result.reason ?? t.notificationsServer.refundDeclined));
          else toast.error(result.outcome === "retry" ? copy.retryWaiting : copy.retrySkipped);
        })
      }
    >
      {busy ? t.admin.treasury.pendingRefundsRetrying : t.admin.treasury.retryRefund}
    </Button>
  );
}
