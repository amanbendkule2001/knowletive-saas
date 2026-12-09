import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

const mocks = vi.hoisted(() => ({
  authorizeTenantWrite: vi.fn(),
  requireTenantPermission: vi.fn(),
  createFeeStructureService: vi.fn(),
  updateFeeStructureVersioned: vi.fn(),
  assignFeeStructureToStudent: vi.fn(),
  writeAudit: vi.fn(),
  db: {
    branch: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
    },
    membership: {
      findFirst: vi.fn(),
    },
    membershipBranch: {
      findMany: vi.fn(),
    },
    feeStructure: {
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    student: {
      findFirst: vi.fn(),
    },
    feeInvoice: {
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    studentFeeInstallment: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
    },
    studentFeePlan: {
      update: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));

vi.mock("@/lib/rbac", () => ({
  authorizeTenantWrite: mocks.authorizeTenantWrite,
  requireTenantPermission: mocks.requireTenantPermission,
}));

vi.mock("@/lib/db", () => ({
  db: mocks.db,
}));

vi.mock("@/lib/audit", () => ({
  writeAudit: mocks.writeAudit,
}));

vi.mock("@/lib/fee-structures", () => ({
  assignFeeStructureToStudent: mocks.assignFeeStructureToStudent,
  createFeeHead: vi.fn(),
  createFeeStructureService: mocks.createFeeStructureService,
  updateFeeStructureVersioned: mocks.updateFeeStructureVersioned,
}));

import {
  assignFeeStructureToStudentAction,
  bulkAssignFeeStructureAction,
  correctFeeInvoiceAction,
  createFeeStructureAction,
  setFeeStructureStatusAction,
  updateFeeStructureVersionedAction,
} from "@/actions/fee-structures";

function makeRestrictedContext(branchId: string, scopeMode: "EXACT_BRANCH" | "BRANCH_AND_DESCENDANTS" = "EXACT_BRANCH") {
  mocks.db.membership.findFirst.mockResolvedValue({
    id: "mem_restricted",
    status: "ACTIVE",
    branchId,
  });
  mocks.db.membershipBranch.findMany.mockResolvedValue([
    {
      branchId,
      scopeMode,
      branch: {
        id: branchId,
        name: branchId === "branch_north" ? "North Campus" : "Main Campus",
        code: branchId === "branch_north" ? "NORTH" : "MAIN",
        branchType: branchId === "branch_main" ? "MAIN" : "SUB_BRANCH",
        collectorCode: null,
        verificationStatus: "VERIFIED",
        isActive: true,
      },
    },
  ]);

  return {
    user: { id: "user_acc", name: "Branch Accountant", email: "acc@test.local", isPlatformOwner: false },
    tenant: { id: "tenant_1", slug: "sunrise", name: "Sunrise" },
    membership: {
      id: "mem_restricted",
      roleKey: "ACCOUNTANT",
      roleName: "Accountant",
      isOwner: false,
      status: "ACTIVE",
      branchId,
    },
    permissions: new Set(["tenant.fees.read", "tenant.fees.write"]),
    isOwnerView: false,
  };
}

function makeTenantWideContext() {
  mocks.db.membership.findFirst.mockResolvedValue({
    id: "mem_admin",
    status: "ACTIVE",
    branchId: null,
  });
  mocks.db.membershipBranch.findMany.mockResolvedValue([]);
  return {
    user: { id: "user_admin", name: "Institute Admin", email: "admin@test.local", isPlatformOwner: false },
    tenant: { id: "tenant_1", slug: "sunrise", name: "Sunrise" },
    membership: {
      id: "mem_admin",
      roleKey: "INSTITUTE_ADMIN",
      roleName: "Institute Admin",
      isOwner: true,
      status: "ACTIVE",
      branchId: null,
    },
    permissions: new Set(["tenant.fees.read", "tenant.fees.write", "tenant.settings.manage"]),
    isOwnerView: false,
  };
}

function makeNoAccessContext() {
  mocks.db.membership.findFirst.mockResolvedValue({
    id: "mem_unassigned",
    status: "ACTIVE",
    branchId: null,
  });
  mocks.db.membershipBranch.findMany.mockResolvedValue([]);
  return {
    user: { id: "user_no_branch", name: "Unassigned Staff", email: "nob@test.local", isPlatformOwner: false },
    tenant: { id: "tenant_1", slug: "sunrise", name: "Sunrise" },
    membership: {
      id: "mem_unassigned",
      roleKey: "ACCOUNTANT",
      roleName: "Accountant",
      isOwner: false,
      status: "ACTIVE",
      branchId: null,
    },
    permissions: new Set(["tenant.fees.read", "tenant.fees.write"]),
    isOwnerView: false,
  };
}

const sampleItems = [{ feeHeadId: "head_1", label: "Tuition", amount: 500_000 }];

describe("Fee Structures & Invoice Actions — Branch Authorization", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.db.branch.findMany.mockResolvedValue([
      { id: "branch_main", parentBranchId: null, isActive: true },
      { id: "branch_north", parentBranchId: "branch_main", isActive: true },
      { id: "branch_south", parentBranchId: "branch_main", isActive: true },
    ]);

    mocks.db.branch.findFirst.mockImplementation(async (args: { where: { id?: string } }) => {
      const id = args.where.id;
      if (id === "branch_main" || id === "branch_north" || id === "branch_south") {
        return { id, isActive: true };
      }
      return null;
    });

    mocks.createFeeStructureService.mockResolvedValue({ id: "fs_1", version: 1 });
    mocks.updateFeeStructureVersioned.mockResolvedValue({ id: "fs_1", version: 2 });
    mocks.assignFeeStructureToStudent.mockResolvedValue({
      feePlan: { id: "plan_1" },
      installments: [{ id: "inst_1" }],
    });
    mocks.db.$transaction.mockImplementation(async (fn: (tx: typeof mocks.db) => Promise<unknown>) =>
      fn(mocks.db),
    );
  });

  it("createFeeStructureAction denies unauthorized branch and unassigned branchId for branch-scoped staff", async () => {
    const ctx = makeRestrictedContext("branch_north", "EXACT_BRANCH");
    mocks.authorizeTenantWrite.mockResolvedValue({ ok: true, ctx });

    const denied = await createFeeStructureAction({
      name: "South Fee",
      branchId: "branch_south",
      items: sampleItems,
    });
    expect(denied.ok).toBe(false);
    expect(denied.error).toContain("Access denied");
    expect(mocks.createFeeStructureService).not.toHaveBeenCalled();

    const deniedGlobal = await createFeeStructureAction({
      name: "Global Fee",
      branchId: null,
      items: sampleItems,
    });
    expect(deniedGlobal.ok).toBe(false);
    expect(deniedGlobal.error).toContain("authorized branch");
    expect(mocks.createFeeStructureService).not.toHaveBeenCalled();

    const allowed = await createFeeStructureAction({
      name: "North Fee",
      branchId: "branch_north",
      items: sampleItems,
    });
    expect(allowed.ok).toBe(true);
    expect(mocks.createFeeStructureService).toHaveBeenCalledTimes(1);
  });

  it("createFeeStructureAction rejects NO_ACCESS users and allows TENANT_WIDE admins", async () => {
    mocks.authorizeTenantWrite.mockResolvedValue({ ok: true, ctx: makeNoAccessContext() });
    const noAccessRes = await createFeeStructureAction({
      name: "Fee",
      branchId: "branch_north",
      items: sampleItems,
    });
    expect(noAccessRes.ok).toBe(false);
    expect(noAccessRes.error).toContain("Access denied");

    mocks.authorizeTenantWrite.mockResolvedValue({ ok: true, ctx: makeTenantWideContext() });
    const adminRes = await createFeeStructureAction({
      name: "Institute Fee",
      branchId: null,
      items: sampleItems,
    });
    expect(adminRes.ok).toBe(true);
  });

  it("updateFeeStructureVersionedAction & setFeeStructureStatusAction block cross-branch modifications", async () => {
    const ctx = makeRestrictedContext("branch_north", "EXACT_BRANCH");
    mocks.authorizeTenantWrite.mockResolvedValue({ ok: true, ctx });

    // Existing structure belongs to South branch
    mocks.db.feeStructure.findFirst.mockResolvedValueOnce({ id: "fs_south", branchId: "branch_south" });
    const updateDenied = await updateFeeStructureVersionedAction("fs_south", {
      name: "Hijack",
      branchId: "branch_north",
      items: sampleItems,
    });
    expect(updateDenied.ok).toBe(false);
    expect(updateDenied.error).toContain("Access denied");
    expect(mocks.updateFeeStructureVersioned).not.toHaveBeenCalled();

    // Existing belongs to North, but target branchId tries to move to South
    mocks.db.feeStructure.findFirst.mockResolvedValueOnce({ id: "fs_north", branchId: "branch_north" });
    const moveDenied = await updateFeeStructureVersionedAction("fs_north", {
      name: "Move",
      branchId: "branch_south",
      items: sampleItems,
    });
    expect(moveDenied.ok).toBe(false);
    expect(moveDenied.error).toContain("Access denied");
    expect(mocks.updateFeeStructureVersioned).not.toHaveBeenCalled();

    // Allowed update within North
    mocks.db.feeStructure.findFirst.mockResolvedValueOnce({ id: "fs_north", branchId: "branch_north" });
    const updateAllowed = await updateFeeStructureVersionedAction("fs_north", {
      name: "North v2",
      branchId: "branch_north",
      items: sampleItems,
    });
    expect(updateAllowed.ok).toBe(true);

    // Status change denied for South structure
    mocks.db.feeStructure.findFirst.mockResolvedValueOnce({
      id: "fs_south",
      name: "South",
      status: "ACTIVE",
      branchId: "branch_south",
    });
    const statusDenied = await setFeeStructureStatusAction("fs_south", "ARCHIVED");
    expect(statusDenied.ok).toBe(false);
    expect(mocks.db.feeStructure.update).not.toHaveBeenCalled();
  });

  it("assignFeeStructureToStudentAction denies students in unauthorized branches and allows BRANCH_AND_DESCENDANTS", async () => {
    const exactCtx = makeRestrictedContext("branch_north", "EXACT_BRANCH");
    mocks.authorizeTenantWrite.mockResolvedValue({ ok: true, ctx: exactCtx });

    mocks.db.student.findFirst.mockResolvedValueOnce({ id: "stu_south", branchId: "branch_south" });
    const denied = await assignFeeStructureToStudentAction({
      studentId: "stu_south",
      feeStructureId: "fs_1",
      scheduleMode: "FULL",
    });
    expect(denied.ok).toBe(false);
    expect(denied.error).toContain("Access denied");
    expect(mocks.assignFeeStructureToStudent).not.toHaveBeenCalled();

    // Unassigned-branch student also denied for branch-scoped staff
    mocks.db.student.findFirst.mockResolvedValueOnce({ id: "stu_none", branchId: null });
    const deniedNull = await assignFeeStructureToStudentAction({
      studentId: "stu_none",
      feeStructureId: "fs_1",
      scheduleMode: "FULL",
    });
    expect(deniedNull.ok).toBe(false);
    expect(mocks.assignFeeStructureToStudent).not.toHaveBeenCalled();

    // Main branch staff with BRANCH_AND_DESCENDANTS can assign to South sub-branch student
    const hierarchyCtx = makeRestrictedContext("branch_main", "BRANCH_AND_DESCENDANTS");
    mocks.authorizeTenantWrite.mockResolvedValue({ ok: true, ctx: hierarchyCtx });
    mocks.db.student.findFirst.mockResolvedValueOnce({ id: "stu_south", branchId: "branch_south" });
    mocks.db.feeStructure.findFirst.mockResolvedValueOnce({ id: "fs_1", branchId: "branch_south" });
    const allowed = await assignFeeStructureToStudentAction({
      studentId: "stu_south",
      feeStructureId: "fs_1",
      scheduleMode: "FULL",
    });
    expect(allowed.ok).toBe(true);
    expect(mocks.assignFeeStructureToStudent).toHaveBeenCalledTimes(1);
  });

  it("bulkAssignFeeStructureAction skips unauthorized students and assigns only allowed branch students", async () => {
    const ctx = makeRestrictedContext("branch_north", "EXACT_BRANCH");
    mocks.authorizeTenantWrite.mockResolvedValue({ ok: true, ctx });
    mocks.db.feeStructure.findFirst.mockResolvedValueOnce({ id: "fs_1", branchId: "branch_north" });

    mocks.db.student.findFirst
      .mockResolvedValueOnce({ id: "stu_north", branchId: "branch_north", firstName: "Aarav", lastName: "N" })
      .mockResolvedValueOnce({ id: "stu_south", branchId: "branch_south", firstName: "Diya", lastName: "S" });

    const res = await bulkAssignFeeStructureAction({
      studentIds: ["stu_north", "stu_south"],
      feeStructureId: "fs_1",
      scheduleMode: "MONTHLY",
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.assignedCount).toBe(1);
      expect(res.skippedCount).toBe(1);
      expect(res.errors).toHaveLength(1);
      expect(res.errors[0]).toContain("Diya S");
    }
    expect(mocks.assignFeeStructureToStudent).toHaveBeenCalledTimes(1);
  });

  it("correctFeeInvoiceAction denies unauthorized invoice branches and allows authorized branches", async () => {
    const ctx = makeRestrictedContext("branch_north", "EXACT_BRANCH");
    mocks.authorizeTenantWrite.mockResolvedValue({ ok: true, ctx });

    mocks.db.feeInvoice.findFirst.mockResolvedValueOnce({
      id: "inv_south",
      tenantId: "tenant_1",
      number: "INV-001",
      title: "Tuition",
      amount: 50_000,
      paidAmount: 0,
      dueDate: new Date("2026-12-30T00:00:00.000Z"),
      status: "PENDING",
      branchId: "branch_south",
      student: { branchId: "branch_south" },
    });

    const denied = await correctFeeInvoiceAction({
      invoiceId: "inv_south",
      newAmountPaise: 45_000,
      reason: "Unauthorized cross-branch edit",
    });
    expect(denied.ok).toBe(false);
    expect(denied.error).toContain("Access denied");
    expect(mocks.db.feeInvoice.update).not.toHaveBeenCalled();

    mocks.db.feeInvoice.findFirst.mockResolvedValueOnce({
      id: "inv_north",
      tenantId: "tenant_1",
      number: "INV-002",
      title: "Tuition",
      amount: 50_000,
      paidAmount: 0,
      dueDate: new Date("2026-12-30T00:00:00.000Z"),
      status: "PENDING",
      branchId: "branch_north",
      student: { branchId: "branch_north" },
    });
    mocks.db.studentFeeInstallment.findFirst.mockResolvedValueOnce(null);

    const allowed = await correctFeeInvoiceAction({
      invoiceId: "inv_north",
      newAmountPaise: 45_000,
      reason: "Approved tuition concession",
    });
    expect(allowed.ok).toBe(true);
    expect(mocks.db.feeInvoice.update).toHaveBeenCalledTimes(1);
  });
});
