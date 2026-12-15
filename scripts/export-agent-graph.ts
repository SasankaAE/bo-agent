import { writeFileSync } from "node:fs";
import { budgetGraphMermaid } from "@bo/agents/graph";

async function main() {
const diagram = await budgetGraphMermaid();
const body = `# Agent graph

Orchestration when \`AGENT_ENGINE=langgraph\`. The legacy supervisor stays the default until this path passes the eval suite. Business math, proposal rows, and \`apply_create_budget\` are unchanged. The graph only decides which of those to call, and where to pause.

Interrupts (\`ask_user\`, \`confirm_intake\`, \`await_approval\`) are their own nodes. A resume re-runs that node from the start, so those nodes do not write to the database. Intake saves, proposals, and budget apply happen in the following node and are idempotent.

Checkpoint thread ids are \`tenantId:chatThreadId\`, built on the server after a user-scoped ownership check. \`tenantId\`, \`userId\`, role, and the database client are passed in \`config.configurable\` on every request and are not stored in the checkpoint.

\`\`\`mermaid
${diagram}
\`\`\`

## Nodes

| Node | What it does |
| --- | --- |
| route | Keyword classification. Injection-shaped text is out of scope. Viewers cannot build, edit, or categorize. |
| prepare | Loads the saved intake when the checkpoint has none, then picks the next question, confirmation, or planning. |
| ask_user | \`interrupt({ type: "ask_user" })\` only. |
| save_answers | Validates the form with Zod and merges it through the existing intake save. Amounts come from the form. |
| confirm_intake | \`interrupt({ type: "confirm_intake" })\` only. |
| apply_confirm | Drafting stays blocked until the person confirms. |
| planner | \`buildBudgetPlan\` / \`runPlanner\`. The model does not compute totals. |
| validate | \`validateBudgetPlan\`. This is the authority. |
| repair | Sends the validator errors back. Stops after 2 repairs. |
| reviewer | Advisory \`runReviewer\`. A failing review does not block a valid plan. |
| propose | Inserts one pending \`create_budget\` row, keyed by thread id and plan hash. |
| await_approval | \`interrupt({ type: "approve_plan" })\` only. |
| apply_decision | Checks the resume schema and the caller's role. |
| validate_edits | Re-validates line edits before apply. |
| apply | Calls the idempotent \`apply_create_budget\` callback. |
| revise | Records the previous proposal as superseded and plans again, at most 3 times. |
| analyze / categorize / edit | Read-only or explanatory. They do not write a budget. |
| respond | Plain-language reply through the output guard. |
`;

writeFileSync("docs/agent-graph.md", body);
console.info(JSON.stringify({ event: "agent_graph_exported", chars: body.length }));
}

void main();
