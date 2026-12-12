type MemberRole = "owner" | "admin" | "member" | "viewer";

export type ProposalStatus = "pending" | "approved" | "rejected" | "applied" | "expired";

export type ProposalSnapshot = {
  tenantId: string;
  status: ProposalStatus;
  fromCategory: string;
  toCategory: string;
  fromBefore: number;
  fromAfter: number;
  toBefore: number;
  toAfter: number;
};

export type LineSnapshot = {
  category: string;
  amountCents: number;
  locked: boolean;
};

export type ProposalDecision =
  | { outcome: "applied"; lines: LineSnapshot[] }
  | { outcome: "already_applied"; lines: LineSnapshot[] }
  | { outcome: "rejected"; lines: LineSnapshot[] }
  | { outcome: "already_rejected"; lines: LineSnapshot[] }
  | { outcome: "not_found" | "not_allowed" | "stale" | "not_pending" };

function canDecide(role: MemberRole): boolean {
  return role === "owner" || role === "admin";
}

export function decideProposal(input: {
  actorRole: MemberRole;
  actorTenantId: string;
  proposal: ProposalSnapshot | null;
  lines: readonly LineSnapshot[];
  decision: "approve" | "reject";
}): ProposalDecision {
  const lines = input.lines.map((line) => ({ ...line }));
  if (!input.proposal || input.proposal.tenantId !== input.actorTenantId) {
    return { outcome: "not_found" };
  }
  if (!canDecide(input.actorRole)) {
    return { outcome: "not_allowed" };
  }
  if (input.decision === "approve" && input.proposal.status === "applied") {
    return { outcome: "already_applied", lines };
  }
  if (input.decision === "reject" && input.proposal.status === "rejected") {
    return { outcome: "already_rejected", lines };
  }
  if (input.proposal.status !== "pending") {
    return { outcome: "not_pending" };
  }
  if (input.decision === "reject") {
    return { outcome: "rejected", lines };
  }
  const from = lines.find((line) => line.category === input.proposal?.fromCategory);
  const to = lines.find((line) => line.category === input.proposal?.toCategory);
  if (!from || !to || from.locked || to.locked || from.amountCents !== input.proposal.fromBefore || to.amountCents !== input.proposal.toBefore) {
    return { outcome: "stale" };
  }
  from.amountCents = input.proposal.fromAfter;
  to.amountCents = input.proposal.toAfter;
  return { outcome: "applied", lines };
}
