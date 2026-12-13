import { ImportWizard } from "@/components/import-wizard";
import { guardTenantPage } from "@/actions/tenant";
import { SecondaryPage } from "@/components/shell/secondary-page";

export default async function ImportPage() {
  await guardTenantPage();
  return (
    <SecondaryPage
      title="Import transactions"
      description="CSV text is trimmed, length-limited, and stripped of control characters before it is saved. Duplicate rows are skipped."
    >
      <ImportWizard />
    </SecondaryPage>
  );
}
