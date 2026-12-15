import { setupLangGraphSchema } from "@bo/agents/graph";

async function main() {
  const url = process.env.LANGGRAPH_DATABASE_URL?.trim();
  if (!url) {
    console.error("Set LANGGRAPH_DATABASE_URL to the direct Postgres connection string, then re-run.");
    process.exit(1);
  }
  await setupLangGraphSchema(url);
  console.info(JSON.stringify({ event: "langgraph_setup", schema: "langgraph" }));
}

void main();
