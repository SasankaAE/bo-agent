import type { BudgetPanelSnapshot } from "@/lib/panel/budget-snapshot";
import { BudgetPanelView } from "./budget-panel-view";

export function BudgetPanel({ snapshot }: { snapshot: BudgetPanelSnapshot }) {
  return <BudgetPanelView snapshot={snapshot} />;
}