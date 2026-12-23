import { and, eq } from "drizzle-orm";
import { after } from "next/server";
import { auth } from "@/auth";
import { checkAccess } from "@/lib/auth/access";
import { brand } from "@/lib/brand";
import { getBrand } from "@/lib/brand/get-brand";
import { getDb } from "@/lib/db/client";
import { members } from "@/lib/db/schema";
import { sendMail } from "@/lib/email/resend";
import { notificationEmail } from "@/lib/email/templates";
import { csvDialect, csvFile } from "@/lib/export/csv";
import { exportBytes, MAX_EXPORT_BYTES, readExportData, reserveExport } from "@/lib/export/read";
import { columnsFile, readmeFile } from "@/lib/export/readme";
import { isSameOrigin } from "@/lib/export/same-origin";
import { EXPORT_TABLE_NAMES, exportSpec } from "@/lib/export/tables";
import { zipStream, type ZipFile } from "@/lib/export/zip";
import { t } from "@/lib/i18n";
import { EXPORT_COPY } from "@/lib/i18n/data-export";
import { reportError } from "@/lib/observability";
import packageJson from "@/package.json";

// "Export all data" (Impostazioni, Tecniche): everything the group owns, as a
// zip of CSV files. Admins only. A POST from the app's own page, because a GET
// could be started by a link in an email.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const refuse = (status: number, error: string) =>
  Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

const LOGO_EXTENSION: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

export async function POST(request: Request): Promise<Response> {
  const errors = t.admin.settings.dataExport.errors;
  if (!isSameOrigin(request.headers)) return refuse(403, errors.forbidden);
  const session = await auth();
  const email = session?.user?.email;
  if (!email || !checkAccess(session.user, "admin").ok) return refuse(403, errors.forbidden);

  try {
    if ((await exportBytes()) > MAX_EXPORT_BYTES) return refuse(413, errors.tooLarge);
    if (!(await reserveExport(email))) return refuse(429, errors.limit);
    after(() => tellAdmins(session.user.fullName || email));

    const now = new Date();
    const { rows, logo } = await readExportData();
    const { appName } = await getBrand();
    const copy = EXPORT_COPY[brand.locale];
    const dialect = csvDialect(brand.locale);
    const files: ZipFile[] = [
      { name: copy.files.readme, content: () => readmeFile(copy, { group: appName, version: packageJson.version, now, rows }) },
      { name: copy.files.columns, content: () => columnsFile(copy, dialect) },
      ...EXPORT_TABLE_NAMES.map((table) => ({
        name: `${table}.csv`,
        content: () => csvFile(exportSpec(table).columns, rows[table], dialect),
      })),
      ...(logo
        ? [{ name: `logo.${LOGO_EXTENSION[logo.type] ?? "img"}`, content: () => Buffer.from(logo.base64, "base64"), stored: true }]
        : []),
    ];
    return new Response(zipStream(files, now), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${zipName(appName, copy.files.zip, now)}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    reportError("data export", e);
    return refuse(500, errors.failed);
  }
}

function zipName(group: string, word: string, now: Date): string {
  const slug = group
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `${slug || "wegrocery"}-${word}-${now.toISOString().slice(0, 10)}.zip`;
}

// Every active admin, whatever their preferences: a copy of everyone's data
// left the app. A mail that fails does not stop the export.
async function tellAdmins(who: string): Promise<void> {
  try {
    const admins = await getDb()
      .select({ email: members.email })
      .from(members)
      .where(and(eq(members.role, "admin"), eq(members.active, true)));
    const { title, body } = t.admin.settings.dataExport.email;
    const message = notificationEmail({ title, body: body(who), href: "/admin?tab=impostazioni&view=tecniche" }, await getBrand());
    for (const admin of admins) {
      const sent = await sendMail({ to: admin.email, ...message });
      if ("error" in sent) console.error("[data export] email not sent:", sent.error);
    }
  } catch (e) {
    reportError("data export email", e);
  }
}
