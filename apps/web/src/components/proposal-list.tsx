"use client";

import { useRouter } from "next/navigation";
import { fromCents } from "@bo/shared";
import { decideProposal } from "@/actions/proposals";
import { notify } from "@/components/toast";
import { Button } from "@/components/ui/button";

export type ProposalCard = {
  id: string;
  kind?: string;
  fromCategory: string;
  toCategory: string;
  amountCents: number;
  fromBefore: number;
  fromAfter: number;
  toBefore: number;
  toAfter: number;
  reason: string;
  status: string;
  createdAt: string;
};

const filters = ["all", "pending", "approved", "rejected", "applied", "expired"] as const;

export function ProposalList({
  proposals,
  status,
  focusId,
  canDecide,
}: {
  proposals: ProposalCard[];
  status: string;
  focusId: string | null;
  canDecide: boolean;
}) {
  const router = useRouter();

  async function decide(id: string, decision: "approve" | "reject") {
    const result = await decideProposal(id, decision);
    if (!result.ok) {
      notify(result.error.message, "error");
      return;
    }
    notify(result.data.status === "applied" ? "Proposal applied." : "Proposal rejected.", "ok");
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 text-sm">
        {filters.map((filter) => (
          <a key={filter} className={filter === status ? "font-medium text-primary" : "text-muted-foreground"} href={filter === "all" ? "/app/proposals" : `/app/proposals?status=${filter}`}>
            {filter}
          </a>
        ))}
      </div>
      <ul className="space-y-3">
        {proposals.length === 0 ? <li className="text-sm text-muted-foreground">No proposals in this view.</li> : null}
        {proposals.map((proposal) => (
          <li key={proposal.id} id={proposal.id} className={proposal.id === focusId ? "rounded-lg border border-primary p-4 text-sm" : "rounded-lg border border-border p-4 text-sm"}>
            <p className="font-medium">{proposal.kind === "create_budget" ? "New budget" : "Reallocation"} · {proposal.status}</p>
            {proposal.kind === "create_budget" ? (
              <p>Creates a budget after approval. Nothing is written until then.</p>
            ) : (
              <>
                <p>
                  Move {fromCents(proposal.amountCents)} from {proposal.fromCategory} to {proposal.toCategory}.
                </p>
                <p>
                  {proposal.fromCategory}: {fromCents(proposal.fromBefore)} → {fromCents(proposal.fromAfter)}
                </p>
                <p>
                  {proposal.toCategory}: {fromCents(proposal.toBefore)} → {fromCents(proposal.toAfter)}
                </p>
              </>
            )}
            <p className="text-muted-foreground">{proposal.reason}</p>
            <p className="text-muted-foreground">{new Date(proposal.createdAt).toLocaleString()}</p>
            {canDecide && proposal.status === "pending" ? (
              <div className="mt-3 flex gap-2">
                <Button type="button" onClick={() => void decide(proposal.id, "approve")}>
                  Approve
                </Button>
                <Button type="button" variant="outline" onClick={() => void decide(proposal.id, "reject")}>
                  Reject
                </Button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
