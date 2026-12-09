import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

const mocks = vi.hoisted(() => ({
  authorizeTenantWrite: vi.fn(),
  writeAudit: vi.fn(),
  db: {
    tenantSubscription: {
      findUnique: vi.fn(),
    },
    branch: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      count: vi.fn(),
    },
    membership: {
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    membershipBranch: {
      upsert: vi.fn(),
      deleteMany: vi.fn(),
      findFirst: vi.fn(),
    },
    $queryRaw: vi.fn(),
    $transaction: vi.fn(),
  },
}));

vi.mock("@/lib/rbac", () => ({
  authorizeTenantWrite: mocks.authorizeTenantWrite,
}));

vi.mock("@/lib/db", () => ({
  db: mocks.db,
}));

vi.mock("@/lib/audit", () => ({
  writeAudit: mocks.writeAudit,
}));

import {
  activateBranchAction,
  archiveBranchAction,
  assignMembershipBranchAction,
  createBranchAction,
  removeMembershipBranchAction,
  updateBranchHierarchyAction,
} from "@/actions/branches";

function makeCtx(features: string[]) {
  return {
    user: { id: "user_admin", name: "Admin", email: "admin@sunrise.test", isPlatformOwner: false },
    tenant: {
      id: "tenant_1",
      slug: "sunrise",
      name: "Sunrise",
      subscription: {
        plan: {
          id: "plan_1",
          key: features.includes("multi_campus") ? "advanced" : "intermediate",
          name: features.includes("multi_campus") ? "Advanced" : "Intermediate",
          features,
        },
      },
    },
    membership: {
      id: "mem_admin",
      roleKey: "INSTITUTE_ADMIN",
      roleName: "Institute Admin",
      isOwner: true,
      status: "ACTIVE",
      branchId: null,
    },
    permissions: new Set(["tenant.settings.read", "tenant.settings.manage"]),
    isOwnerView: false,
  };
}

describe("Multi-Campus Feature Gating & Branch Administration Actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.db.$queryRaw.mockResolvedValue([{ id: "tenant_1" }]);
    mocks.db.$transaction.mockImplementation(async (fn: (tx: typeof mocks.db) => Promise<unknown>) =>
      fn(mocks.db),
    );
  });

  it("blocks all branch & staff-branch actions when plan lacks multi_campus feature", async () => {
    mocks.authorizeTenantWrite.mockResolvedValue({
      ok: true,
      ctx: makeCtx(["core", "fees", "staff"]),
    });

    const fdCreate = new FormData();
    fdCreate.set("name", "North Campus");
    fdCreate.set("code", "NORTH");
    const r1 = await createBranchAction({}, fdCreate);
    expect(r1.error).toContain("Multi-campus management is not included");
    expect(mocks.db.branch.create).not.toHaveBeenCalled();

    const fdEdit = new FormData();
    fdEdit.set("branchId", "b_1");
    fdEdit.set("name", "North Updated");
    const r2 = await updateBranchHierarchyAction({}, fdEdit);
    expect(r2.error).toContain("Multi-campus management is not included");
    expect(mocks.db.branch.update).not.toHaveBeenCalled();

    const fdArchive = new FormData();
    fdArchive.set("branchId", "b_1");
    const r3 = await archiveBranchAction({}, fdArchive);
    expect(r3.error).toContain("Multi-campus management is not included");

    const r4 = await activateBranchAction({}, fdArchive);
    expect(r4.error).toContain("Multi-campus management is not included");

    const fdAssign = new FormData();
    fdAssign.set("membershipId", "mem_2");
    fdAssign.set("branchId", "b_1");
    fdAssign.set("scopeMode", "EXACT_BRANCH");
    const r5 = await assignMembershipBranchAction({}, fdAssign);
    expect(r5.error).toContain("Multi-campus management is not included");
    expect(mocks.db.membershipBranch.upsert).not.toHaveBeenCalled();

    const r6 = await removeMembershipBranchAction({}, fdAssign);
    expect(r6.error).toContain("Multi-campus management is not included");
    expect(mocks.db.membershipBranch.deleteMany).not.toHaveBeenCalled();
  });

  it("allows branch creation, hierarchy update (blocking cycles), and staff assignment when multi_campus is enabled", async () => {
    mocks.authorizeTenantWrite.mockResolvedValue({
      ok: true,
      ctx: makeCtx(["core", "fees", "staff", "multi_campus"]),
    });

    // 1. Create branch succeeds
    mocks.db.branch.findUnique.mockResolvedValueOnce(null);
    mocks.db.branch.create.mockResolvedValueOnce({
      id: "b_north",
      name: "North Campus",
      code: "NORTH",
      branchType: "MAIN",
    });

    const fdCreate = new FormData();
    fdCreate.set("name", "North Campus");
    fdCreate.set("code", "NORTH");
    fdCreate.set("branchType", "MAIN");
    const createRes = await createBranchAction({}, fdCreate);
    expect(createRes.success).toContain("North Campus");

    // 2. Self-parenting hierarchy update is rejected
    mocks.db.branch.findFirst.mockResolvedValueOnce({
      id: "b_north",
      name: "North Campus",
      code: "NORTH",
      parentBranchId: null,
      branchType: "MAIN",
    });
    const fdCycle = new FormData();
    fdCycle.set("branchId", "b_north");
    fdCycle.set("name", "North Campus");
    fdCycle.set("code", "NORTH");
    fdCycle.set("parentBranchId", "b_north");
    const cycleRes = await updateBranchHierarchyAction({}, fdCycle);
    expect(cycleRes.error).toContain("own parent");

    // 3. Valid hierarchy update succeeds
    mocks.db.branch.findFirst
      .mockResolvedValueOnce({
        id: "b_sub",
        name: "Sub Campus",
        code: "SUB",
        parentBranchId: null,
        branchType: "MAIN",
      })
      .mockResolvedValueOnce({
        id: "b_north",
        parentBranchId: null,
        isActive: true,
      });
    mocks.db.branch.update.mockResolvedValueOnce({
      id: "b_sub",
      name: "Sub Campus",
    });

    const fdValidEdit = new FormData();
    fdValidEdit.set("branchId", "b_sub");
    fdValidEdit.set("name", "Sub Campus");
    fdValidEdit.set("code", "SUB");
    fdValidEdit.set("branchType", "SUB_BRANCH");
    fdValidEdit.set("parentBranchId", "b_north");
    const editRes = await updateBranchHierarchyAction({}, fdValidEdit);
    expect(editRes.success).toContain("hierarchy updated");

    // 4. TENANT_WIDE assignment is rejected; BRANCH_AND_DESCENDANTS succeeds
    const fdTenantWide = new FormData();
    fdTenantWide.set("membershipId", "mem_2");
    fdTenantWide.set("branchId", "b_north");
    fdTenantWide.set("scopeMode", "TENANT_WIDE");
    const twRes = await assignMembershipBranchAction({}, fdTenantWide);
    expect(twRes.error).toContain("Tenant-wide authorization cannot be granted");

    mocks.db.membership.findFirst.mockResolvedValueOnce({ id: "mem_2", userId: "u_2" });
    mocks.db.branch.findFirst.mockResolvedValueOnce({ id: "b_north", name: "North Campus" });
    mocks.db.membershipBranch.upsert.mockResolvedValueOnce({ id: "mb_1" });

    const fdDesc = new FormData();
    fdDesc.set("membershipId", "mem_2");
    fdDesc.set("branchId", "b_north");
    fdDesc.set("scopeMode", "BRANCH_AND_DESCENDANTS");
    const assignRes = await assignMembershipBranchAction({}, fdDesc);
    expect(assignRes.success).toContain("BRANCH_AND_DESCENDANTS");
  });
});
