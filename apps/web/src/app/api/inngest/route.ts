import { serve } from "inngest/next";
import { analyzeTenant, categorizeBatch, downgradePlans, embeddingBackfill, expireProposals, pruneGraphCheckpoints, weeklyAnalysis } from "@/inngest/functions";
import { inngest } from "@/inngest/client";

export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: [weeklyAnalysis, analyzeTenant, categorizeBatch, embeddingBackfill, expireProposals, pruneGraphCheckpoints, downgradePlans],
});
