import { describe, expect, it } from "vitest";
import { decideProposal, type LineSnapshot, type ProposalSnapshot } from "./proposals";

const lines: LineSnapshot[] = [
  { category: "Food", amountCents: 20_000, locked: false },
  { category: "Fun", amountCents: 80_000, locked: false },
];

const proposal: ProposalSnapshot = {
  tenantId: "tenant-a",
  status: "pending",
  fromCategory: "Fun",
  toCategory: "Food",
  fromBefore: 80_000,
  fromAfter: 70_000,
  toBefore: 20_000,
  toAfter: 30_000,
};

describe("apply_proposal rules", () => {
  it("applies once and leaves the lines unchanged on a second approval", () => {
    const first = decideProposal({ actorRole: "admin", actorTenantId: "tenant-a", proposal, lines, decision: "approve" });
    expect(first.outcome).toBe("applied");
    if (first.outcome !== "applied") return;
    const again = decideProposal({
      actorRole: "admin",
      actorTenantId: "tenant-a",
      proposal: { ...proposal, status: "applied" },
      lines: first.lines,
      decision: "approve",
    });
    expect(again.outcome).toBe("already_applied");
    if (again.outcome !== "already_applied") return;
    expect(again.lines).toEqual(first.lines);
  });

  it("refuses a stale before-value", () => {
    const result = decideProposal({
      actorRole: "owner",
      actorTenantId: "tenant-a",
      proposal,
      lines: [{ category: "Fun", amountCents: 50_000, locked: false }, { category: "Food", amountCents: 20_000, locked: false }],
      decision: "approve",
    });
    expect(result.outcome).toBe("stale");
  });

  it("hides another tenant and blocks members", () => {
    expect(decideProposal({ actorRole: "owner", actorTenantId: "tenant-b", proposal, lines, decision: "approve" }).outcome).toBe("not_found");
    expect(decideProposal({ actorRole: "member", actorTenantId: "tenant-a", proposal, lines, decision: "approve" }).outcome).toBe("not_allowed");
  });
});
