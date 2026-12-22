import { getAllSuppliersAdmin, getAllCatalogProducts } from "@/lib/db/queries";
import { adminHref } from "@/lib/admin/nav";
import { CreatePanel } from "./create-toggle";
import { FornitoriForm, FornitoriList } from "./fornitori-forms";

export async function TabFornitori({ creating }: { creating: boolean }) {
  const [suppliers, catalogBySupplier] = await Promise.all([
    getAllSuppliersAdmin(),
    getAllCatalogProducts(),
  ]);
  const productCounts = Object.fromEntries(
    Object.entries(catalogBySupplier).map(([id, list]) => [id, list.filter((p) => p.active).length]),
  );

  return (
    <div className="space-y-4">
      {creating && (
        <CreatePanel backHref={adminHref("catalogo", "fornitori")}>
          <FornitoriForm />
        </CreatePanel>
      )}
      <FornitoriList suppliers={suppliers} productCounts={productCounts} />
    </div>
  );
}
