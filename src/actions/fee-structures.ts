"use server";

import { revalidatePath } from "next/cache";
import { FeeStructureStatus } from "@prisma/client";
import { authorizeTenantWrite, requireTenantPermission } from "@/lib/rbac";
import { resolveUserBranchScope, verifyBranchAccess } from "@/lib/branch";
import {
  getInstitutionVsStudentReconciliation,
  detectFinancialDiscrepancies,
  type ReconciliationScope,
} from "@/lib/finance-reconciliation";
import { db } from "@/lib/db";
import { writeAudit } from "@/lib/audit";
import {
  assignFeeStructureToStudent,
  createFeeHead,
  createFeeStructureService,
  updateFeeStructureVersioned,
  type FeeBreakdownItemInput,
} from "@/lib/fee-structures";

export async function createFeeHeadAction(input: {
  name: string;
  description?: string | null;
}) {
  const auth = await authorizeTenantWrite("tenant.fees.write");
  if (!auth.ok) return { ok: false as const, error: auth.error };

  const clean = input.name.trim();
  if (clean.length < 2) {
    return { ok: false as const, error: "Fee category name must be at least 2 characters." };
  }

  try {
    const head = await createFeeHead({
      tenantId: auth.ctx.tenant.id,
      name: clean,
      description: input.description ?? null,
    });
    await writeAudit({
      tenantId: auth.ctx.tenant.id,
      actorId: auth.ctx.user.id,
      actorName: auth.ctx.user.name,
      action: "fee_head.created",
      entity: "FeeHead",
      entityId: head.id,
      meta: { key: head.key, name: head.name },
    });
    revalidatePath("/app/fees");
    return { ok: true as const, feeHead: head };
  } catch (err: unknown) {
    return {
      ok: false as const,
      error: err instanceof Error ? err.message : "Failed to create fee category.",
    };
  }
}

export async function toggleFeeHeadAction(feeHeadId: string, isActive: boolean) {
  const auth = await authorizeTenantWrite("tenant.fees.write");
  if (!auth.ok) return { ok: false as const, error: auth.error };

  try {
    const updated = await db.feeHead.updateMany({
      where: { id: feeHeadId, tenantId: auth.ctx.tenant.id },
      data: { isActive },
    });
    if (updated.count === 0) {
      return { ok: false as const, error: "Fee category not found." };
    }
    revalidatePath("/app/fees");
    return { ok: true as const };
  } catch (err: unknown) {
    return {
      ok: false as const,
      error: err instanceof Error ? err.message : "Failed to update fee category.",
    };
  }
}

export interface FeeStructureFormPayload {
  name: string;
  code?: string | null;
  description?: string | null;
  academicYearId?: string | null;
  classId?: string | null;
  branchId?: string | null;
  studentGroup?: string | null;
  status?: FeeStructureStatus;
  effectiveFrom?: string | null;
  effectiveTo?: string | null;
  defaultDiscountType?: "NONE" | "FIXED" | "PERCENTAGE";
  defaultDiscountValue?: number;
  scholarshipName?: string | null;
  concessionNotes?: string | null;
  lateFeeApplicable?: boolean;
  lateFeeOverrideType?: string | null;
  lateFeeOverrideAmount?: number | null;
  items: FeeBreakdownItemInput[];
}

export async function createFeeStructureAction(payload: FeeStructureFormPayload) {
  const auth = await authorizeTenantWrite("tenant.fees.write");
  if (!auth.ok) return { ok: false as const, error: auth.error };

  if (!payload.name?.trim()) {
    return { ok: false as const, error: "Fee structure name is required." };
  }
  if (!payload.items || payload.items.length === 0) {
    return { ok: false as const, error: "Add at least one fee category item." };
  }
  const branchScope = await resolveUserBranchScope(auth.ctx);
  if (payload.branchId) {
    const allowed = await verifyBranchAccess(auth.ctx, payload.branchId);
    if (!allowed.ok) return { ok: false as const, error: allowed.error };
  } else {
    const baseAccess = await verifyBranchAccess(auth.ctx, null);
    if (!baseAccess.ok) return { ok: false as const, error: baseAccess.error };
    if (branchScope.isBranchScoped) {
      return {
        ok: false as const,
        error: "Branch-scoped staff must assign the fee structure to an authorized branch.",
      };
    }
  }

  try {
    const created = await createFeeStructureService({
      tenantId: auth.ctx.tenant.id,
      academicYearId: payload.academicYearId || null,
      classId: payload.classId || null,
      branchId: payload.branchId || null,
      studentGroup: payload.studentGroup || null,
      name: payload.name,
      code: payload.code || null,
      description: payload.description || null,
      status: payload.status || "ACTIVE",
      effectiveFrom: payload.effectiveFrom ? new Date(payload.effectiveFrom) : new Date(),
      effectiveTo: payload.effectiveTo ? new Date(payload.effectiveTo) : null,
      defaultDiscountType: payload.defaultDiscountType || "NONE",
      defaultDiscountValue: payload.defaultDiscountValue ?? 0,
      scholarshipName: payload.scholarshipName || null,
      concessionNotes: payload.concessionNotes || null,
      lateFeeApplicable: payload.lateFeeApplicable ?? true,
      lateFeeOverrideType: payload.lateFeeOverrideType || null,
      lateFeeOverrideAmount: payload.lateFeeOverrideAmount ?? null,
      items: payload.items,
      createdById: auth.ctx.user.id,
      actorName: auth.ctx.user.name,
    });
    revalidatePath("/app/fees");
    revalidatePath("/app/fees/new");
    return { ok: true as const, structureId: created.id, version: created.version };
  } catch (err: unknown) {
    return {
      ok: false as const,
      error: err instanceof Error ? err.message : "Failed to create fee structure.",
    };
  }
}

export async function updateFeeStructureVersionedAction(
  feeStructureId: string,
  payload: FeeStructureFormPayload,
) {
  const auth = await authorizeTenantWrite("tenant.fees.write");
  if (!auth.ok) return { ok: false as const, error: auth.error };

  const existing = await db.feeStructure.findFirst({
    where: { id: feeStructureId, tenantId: auth.ctx.tenant.id },
    select: { id: true, branchId: true },
  });
  if (!existing) return { ok: false as const, error: "Fee structure not found." };

  const branchScope = await resolveUserBranchScope(auth.ctx);
  const existingAccess = await verifyBranchAccess(auth.ctx, existing.branchId);
  if (!existingAccess.ok) {
    return { ok: false as const, error: existingAccess.error };
  }
  if (branchScope.isBranchScoped && !existing.branchId) {
    return {
      ok: false as const,
      error: "Access denied. Branch-scoped staff cannot modify institute-wide fee structures.",
    };
  }

  if (payload.branchId) {
    const allowed = await verifyBranchAccess(auth.ctx, payload.branchId);
    if (!allowed.ok) return { ok: false as const, error: allowed.error };
  } else if (branchScope.isBranchScoped) {
    return {
      ok: false as const,
      error: "Branch-scoped staff must keep the fee structure scoped to an authorized branch.",
    };
  }

  try {
    const result = await updateFeeStructureVersioned(feeStructureId, auth.ctx.tenant.id, {
      academicYearId: payload.academicYearId || null,
      classId: payload.classId || null,
      branchId: payload.branchId || null,
      studentGroup: payload.studentGroup || null,
      name: payload.name,
      description: payload.description || null,
      status: payload.status || "ACTIVE",
      effectiveFrom: payload.effectiveFrom ? new Date(payload.effectiveFrom) : undefined,
      effectiveTo: payload.effectiveTo ? new Date(payload.effectiveTo) : null,
      defaultDiscountType: payload.defaultDiscountType || "NONE",
      defaultDiscountValue: payload.defaultDiscountValue ?? 0,
      scholarshipName: payload.scholarshipName || null,
      concessionNotes: payload.concessionNotes || null,
      lateFeeApplicable: payload.lateFeeApplicable ?? true,
      lateFeeOverrideType: payload.lateFeeOverrideType || null,
      lateFeeOverrideAmount: payload.lateFeeOverrideAmount ?? null,
      items: payload.items,
      createdById: auth.ctx.user.id,
      actorName: auth.ctx.user.name,
    });
    revalidatePath("/app/fees");
    revalidatePath("/app/fees/new");
    return { ok: true as const, structureId: result.id, version: result.version };
  } catch (err: unknown) {
    return {
      ok: false as const,
      error: err instanceof Error ? err.message : "Failed to update fee structure.",
    };
  }
}

export async function setFeeStructureStatusAction(
  feeStructureId: string,
  status: FeeStructureStatus,
) {
  const auth = await authorizeTenantWrite("tenant.fees.write");
  if (!auth.ok) return { ok: false as const, error: auth.error };

  try {
    const existing = await db.feeStructure.findFirst({
      where: { id: feeStructureId, tenantId: auth.ctx.tenant.id },
      select: { id: true, name: true, status: true, branchId: true },
    });
    if (!existing) return { ok: false as const, error: "Fee structure not found." };

    const branchScope = await resolveUserBranchScope(auth.ctx);
    const allowed = await verifyBranchAccess(auth.ctx, existing.branchId);
    if (!allowed.ok) return { ok: false as const, error: allowed.error };
    if (branchScope.isBranchScoped && !existing.branchId) {
      return {
        ok: false as const,
        error: "Access denied. Branch-scoped staff cannot change institute-wide fee structure status.",
      };
    }

    await db.feeStructure.update({
      where: { id: existing.id },
      data: {
        status,
        ...(status === "ARCHIVED" ? { effectiveTo: new Date() } : {}),
      },
    });

    await writeAudit({
      tenantId: auth.ctx.tenant.id,
      actorId: auth.ctx.user.id,
      actorName: auth.ctx.user.name,
      action: "fee_structure.status_changed",
      entity: "FeeStructure",
      entityId: existing.id,
      meta: { from: existing.status, to: status, name: existing.name },
    });

    revalidatePath("/app/fees");
    revalidatePath("/app/fees/new");
    return { ok: true as const };
  } catch (err: unknown) {
    return {
      ok: false as const,
      error: err instanceof Error ? err.message : "Failed to change fee structure status.",
    };
  }
}

export interface AssignFeeStructurePayload {
  studentId: string;
  feeStructureId: string;
  selectedOptionalHeadIds?: string[];
  discountType?: "NONE" | "FIXED" | "PERCENTAGE";
  discountValue?: number;
  scholarshipAmount?: number;
  approvedAdjustment?: number;
  adjustmentReason?: string | null;
  scheduleMode: "FULL" | "MONTHLY" | "QUARTERLY" | "CUSTOM";
  installmentCount?: number;
  admissionAmount?: number;
  startDate?: string | null;
  customInstallments?: Array<{ title?: string; dueDate: string; amount: number; allowPartial?: boolean }>;
  notes?: string | null;
}

export async function assignFeeStructureToStudentAction(payload: AssignFeeStructurePayload) {
  const auth = await authorizeTenantWrite("tenant.fees.write");
  if (!auth.ok) return { ok: false as const, error: auth.error };

  const student = await db.student.findFirst({
    where: { id: payload.studentId, tenantId: auth.ctx.tenant.id },
    select: { id: true, branchId: true },
  });
  if (!student) return { ok: false as const, error: "Student not found." };

  const branchScope = await resolveUserBranchScope(auth.ctx);
  const hasBranchAccess = await verifyBranchAccess(auth.ctx, student.branchId);
  if (!hasBranchAccess.ok) {
    return { ok: false as const, error: hasBranchAccess.error };
  }
  if (branchScope.isBranchScoped && !student.branchId) {
    return { ok: false as const, error: "Access denied for unassigned-branch student." };
  }

  const structure = await db.feeStructure.findFirst({
    where: { id: payload.feeStructureId, tenantId: auth.ctx.tenant.id },
    select: { id: true, branchId: true },
  });
  if (!structure) return { ok: false as const, error: "Fee structure not found." };
  if (structure.branchId) {
    const structAccess = await verifyBranchAccess(auth.ctx, structure.branchId);
    if (!structAccess.ok) {
      return { ok: false as const, error: structAccess.error };
    }
  }

  try {
    const result = await assignFeeStructureToStudent({
      tenantId: auth.ctx.tenant.id,
      studentId: payload.studentId,
      feeStructureId: payload.feeStructureId,
      selectedOptionalHeadIds: payload.selectedOptionalHeadIds,
      discountType: payload.discountType,
      discountValue: payload.discountValue,
      scholarshipAmount: payload.scholarshipAmount,
      approvedAdjustment: payload.approvedAdjustment,
      adjustmentReason: payload.adjustmentReason,
      scheduleMode: payload.scheduleMode,
      installmentCount: payload.installmentCount,
      admissionAmount: payload.admissionAmount,
      startDate: payload.startDate ? new Date(payload.startDate) : new Date(),
      customInstallments: payload.customInstallments?.map((c) => ({
        title: c.title,
        dueDate: new Date(c.dueDate),
        amount: c.amount,
        allowPartial: c.allowPartial,
      })),
      notes: payload.notes,
      assignedById: auth.ctx.user.id,
      actorName: auth.ctx.user.name,
    });

    revalidatePath("/app/fees");
    revalidatePath(`/app/students/${payload.studentId}`);
    return {
      ok: true as const,
      feePlanId: result.feePlan.id,
      installmentCount: result.installments.length,
    };
  } catch (err: unknown) {
    return {
      ok: false as const,
      error: err instanceof Error ? err.message : "Failed to assign fee structure.",
    };
  }
}

export async function bulkAssignFeeStructureAction(input: {
  studentIds: string[];
  feeStructureId: string;
  scheduleMode: "FULL" | "MONTHLY" | "QUARTERLY";
  installmentCount?: number;
  admissionAmount?: number;
  startDate?: string | null;
}) {
  const auth = await authorizeTenantWrite("tenant.fees.write");
  if (!auth.ok) return { ok: false as const, error: auth.error };

  const uniqueIds = Array.from(new Set(input.studentIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    return { ok: false as const, error: "Select at least one student." };
  }

  const branchScope = await resolveUserBranchScope(auth.ctx);
  const baseAccess = await verifyBranchAccess(auth.ctx, null);
  if (!baseAccess.ok) {
    return { ok: false as const, error: baseAccess.error };
  }

  const structure = await db.feeStructure.findFirst({
    where: { id: input.feeStructureId, tenantId: auth.ctx.tenant.id },
    select: { id: true, branchId: true },
  });
  if (!structure) {
    return { ok: false as const, error: "Fee structure not found." };
  }
  if (structure.branchId) {
    const structAccess = await verifyBranchAccess(auth.ctx, structure.branchId);
    if (!structAccess.ok) {
      return { ok: false as const, error: structAccess.error };
    }
  }

  let assignedCount = 0;
  let skippedCount = 0;
  const errors: string[] = [];

  for (const studentId of uniqueIds) {
    const student = await db.student.findFirst({
      where: { id: studentId, tenantId: auth.ctx.tenant.id },
      select: { id: true, branchId: true, firstName: true, lastName: true },
    });
    if (!student) {
      skippedCount += 1;
      continue;
    }

    const allowed = await verifyBranchAccess(auth.ctx, student.branchId);
    if (!allowed.ok || (branchScope.isBranchScoped && !student.branchId)) {
      skippedCount += 1;
      errors.push(
        `${student.firstName} ${student.lastName}: ${!allowed.ok ? allowed.error : "branch access denied"}`,
      );
      continue;
    }

    try {
      await assignFeeStructureToStudent({
        tenantId: auth.ctx.tenant.id,
        studentId: student.id,
        feeStructureId: input.feeStructureId,
        scheduleMode: input.scheduleMode,
        installmentCount: input.installmentCount,
        admissionAmount: input.admissionAmount,
        startDate: input.startDate ? new Date(input.startDate) : new Date(),
        assignedById: auth.ctx.user.id,
        actorName: auth.ctx.user.name,
      });
      assignedCount += 1;
    } catch (err: unknown) {
      skippedCount += 1;
      errors.push(
        `${student.firstName} ${student.lastName}: ${err instanceof Error ? err.message : "assignment failed"}`,
      );
    }
  }

  revalidatePath("/app/fees");
  return { ok: true as const, assignedCount, skippedCount, errors };
}

/**
 * Audited FeeInvoice correction for unpaid or partially-paid invoices.
 * Refuses to mutate PAID or WAIVED invoices or reduce below already paidAmount.
 */
export async function correctFeeInvoiceAction(input: {
  invoiceId: string;
  newAmountPaise?: number;
  newDueDate?: string;
  newTitle?: string;
  reason: string;
}) {
  const auth = await authorizeTenantWrite("tenant.fees.write");
  if (!auth.ok) return { ok: false as const, error: auth.error };

  if (!input.reason?.trim() || input.reason.trim().length < 5) {
    return { ok: false as const, error: "Provide an audit reason (at least 5 characters) for invoice correction." };
  }

  const invoice = await db.feeInvoice.findFirst({
    where: { id: input.invoiceId, tenantId: auth.ctx.tenant.id },
    include: { student: { select: { branchId: true } } },
  });
  if (!invoice) return { ok: false as const, error: "Invoice not found." };

  const branchScope = await resolveUserBranchScope(auth.ctx);
  const effectiveBranchId = invoice.branchId ?? invoice.student.branchId;
  const allowed = await verifyBranchAccess(auth.ctx, effectiveBranchId);
  if (!allowed.ok) return { ok: false as const, error: allowed.error };
  if (branchScope.isBranchScoped && !effectiveBranchId) {
    return { ok: false as const, error: "Access denied for invoice branch." };
  }

  if (invoice.status === "PAID" || invoice.status === "WAIVED") {
    return {
      ok: false as const,
      error: `Cannot edit a ${invoice.status} invoice directly. Use receipt reversal or credit adjustment instead.`,
    };
  }

  const nextAmount = input.newAmountPaise !== undefined ? Math.round(input.newAmountPaise) : invoice.amount;
  if (nextAmount < invoice.paidAmount) {
    return {
      ok: false as const,
      error: `Corrected amount (₹${(nextAmount / 100).toFixed(2)}) cannot be less than already paid amount (₹${(invoice.paidAmount / 100).toFixed(2)}).`,
    };
  }
  if (nextAmount <= 0) {
    return { ok: false as const, error: "Invoice amount must be greater than ₹0." };
  }

  const nextDueDate = input.newDueDate ? new Date(input.newDueDate) : invoice.dueDate;
  const todayStart = new Date();
  todayStart.setUTCHours(0, 0, 0, 0);

  const nextStatus =
    invoice.paidAmount >= nextAmount
      ? "PAID"
      : invoice.paidAmount > 0
        ? "PARTIAL"
        : nextDueDate < todayStart
          ? "OVERDUE"
          : "PENDING";

  try {
    await db.$transaction(async (tx) => {
      await tx.feeInvoice.update({
        where: { id: invoice.id },
        data: {
          amount: nextAmount,
          dueDate: nextDueDate,
          title: input.newTitle?.trim() || invoice.title,
          status: nextStatus,
          ...(nextStatus === "PAID" ? { paidAt: new Date() } : {}),
        },
      });

      const linkedInstallment = await tx.studentFeeInstallment.findFirst({
        where: { feeInvoiceId: invoice.id, tenantId: invoice.tenantId, status: { not: "CANCELLED" } },
      });
      if (linkedInstallment) {
        const instStatus =
          invoice.paidAmount >= nextAmount
            ? "PAID"
            : invoice.paidAmount > 0
              ? "PARTIALLY_PAID"
              : nextDueDate < todayStart
                ? "OVERDUE"
                : nextDueDate.toDateString() === new Date().toDateString()
                  ? "DUE"
                  : "UPCOMING";

        await tx.studentFeeInstallment.update({
          where: { id: linkedInstallment.id },
          data: {
            originalAmount: Math.max(0, nextAmount - linkedInstallment.lateFeeAmount),
            dueDate: nextDueDate,
            status: instStatus,
          },
        });

        const activeInsts = await tx.studentFeeInstallment.findMany({
          where: { planId: linkedInstallment.planId, tenantId: invoice.tenantId, status: { not: "CANCELLED" } },
          select: { originalAmount: true, discountAmount: true, lateFeeAmount: true },
        });
        await tx.studentFeePlan.update({
          where: { id: linkedInstallment.planId },
          data: {
            payableAmount: activeInsts.reduce(
              (s, i) => s + Math.max(0, i.originalAmount - i.discountAmount + i.lateFeeAmount),
              0,
            ),
          },
        });
      }

      await writeAudit(
        {
          tenantId: invoice.tenantId,
          actorId: auth.ctx.user.id,
          actorName: auth.ctx.user.name,
          action: "fee.invoice.corrected",
          entity: "FeeInvoice",
          entityId: invoice.id,
          meta: {
            number: invoice.number,
            previousAmount: invoice.amount,
            newAmount: nextAmount,
            previousDueDate: invoice.dueDate.toISOString(),
            newDueDate: nextDueDate.toISOString(),
            reason: input.reason.trim(),
          },
        },
        tx,
      );
    });

    revalidatePath("/app/fees");
    revalidatePath(`/app/fees/${invoice.id}`);
    return { ok: true as const };
  } catch (err: unknown) {
    return {
      ok: false as const,
      error: err instanceof Error ? err.message : "Failed to correct invoice.",
    };
  }
}

/**
 * Tenant-scoped Institution vs Student reconciliation for `/app/fees?tab=reconciliation`.
 */
export async function getTenantReconciliationAction(filters?: {
  branchId?: string;
  classId?: string;
  academicYearId?: string;
  studentId?: string;
  search?: string;
}) {
  const ctx = await requireTenantPermission("tenant.fees.read");
  const branchScope = await resolveUserBranchScope(ctx);

  let effectiveBranchId = filters?.branchId || undefined;
  if (branchScope.isBranchScoped) {
    if (effectiveBranchId && !branchScope.allowedBranchIds.includes(effectiveBranchId)) {
      throw new Error("Access denied for requested branch.");
    }
    if (!effectiveBranchId && branchScope.allowedBranchIds.length === 1) {
      effectiveBranchId = branchScope.allowedBranchIds[0];
    }
  }

  const scope: ReconciliationScope = {
    tenantId: ctx.tenant.id,
    branchId: effectiveBranchId,
    classId: filters?.classId || undefined,
    academicYearId: filters?.academicYearId || undefined,
    studentId: filters?.studentId || undefined,
    search: filters?.search || undefined,
  };

  const [reconciliation, discrepancies] = await Promise.all([
    getInstitutionVsStudentReconciliation(scope),
    detectFinancialDiscrepancies(scope),
  ]);

  if (branchScope.isBranchScoped && !effectiveBranchId) {
    reconciliation.studentRows = reconciliation.studentRows.filter(
      (r) => !r.branchId || branchScope.allowedBranchIds.includes(r.branchId),
    );
    reconciliation.branchSummaries = reconciliation.branchSummaries.filter(
      (b) => b.branchId === "UNASSIGNED" || branchScope.allowedBranchIds.includes(b.branchId),
    );
  }

  return { reconciliation, discrepancies };
}
