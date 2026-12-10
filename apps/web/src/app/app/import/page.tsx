import { ImportWizard } from "@/components/import-wizard";
import { guardTenantPage } from "@/actions/tenant";

export default async function ImportPage() {
  await guardTenantPage();
  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-semibold">Import transactions</h1>
      <p className="text-sm text-muted-foreground">
        CSV text is trimmed, length-limited, and stripped of control characters before it is saved.
        Duplicate rows are skipped.
      </p>
      <ImportWizard />
    </div>
  );
}
