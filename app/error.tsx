"use client";

import { useEffect } from "react";
import { t } from "@/lib/i18n";
import { Button } from "@/components/ui/button";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div
      data-app-render-error
      className="flex min-h-dvh flex-col items-center justify-center p-6 text-center"
      style={{ background: "var(--frame)" }}
    >
      <div className="w-full max-w-[320px] rounded-card border border-border bg-card p-6">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-danger-bg text-2xl">
          ⚠
        </div>
        <p className="text-[15px] font-semibold text-foreground">{t.common.somethingWentWrong}</p>
        <p className="mt-1 text-[13px] text-secondary-foreground">{error.message || t.common.unexpectedError}</p>
        <Button
          onClick={reset}
          block className="mt-4"
        >
          {t.common.retry}
        </Button>
      </div>
    </div>
  );
}
