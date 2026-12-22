import Link from "next/link";
import { t } from "@/lib/i18n";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";

export default function NotFound() {
  return (
    <div
      className="flex min-h-dvh flex-col items-center justify-center p-6 text-center"
      style={{ background: "var(--frame)" }}
    >
      <div className="w-full max-w-[320px] rounded-card border border-border bg-card p-6">
        <p className="tabular-nums text-[40px] font-bold text-muted-foreground">404</p>
        <p className="mt-1 text-[15px] font-semibold text-foreground">{t.common.pageNotFound}</p>
        <Link
          href="/"
          className={cn(buttonVariants({ block: true }), "mt-4 block")}
        >
          {t.common.backToHome}
        </Link>
      </div>
    </div>
  );
}
