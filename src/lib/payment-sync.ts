import type { Prisma } from "@prisma/client";
import type { InstallmentStatus } from "@/lib/installments";

/**
 * Synchronizes StudentFeeInstallment statuses linked to a FeeInvoice after any
 * payment, credit allocation, waiver, or reversal. Must be invoked inside the same
 * atomic DB transaction as the FeeInvoice update.
 */
export async function syncInstallmentsForInvoice(
  tx: Prisma.TransactionClient,
  params: {
    tenantId: string;
    feeInvoiceId: string;
    newPaidAmount: number;
    invoiceAmount: number;
    dueDate: Date;
    isWaived?: boolean;
  },
) {
  const { tenantId, feeInvoiceId, newPaidAmount, invoiceAmount, dueDate, isWaived = false } = params;

  const linkedInstallments = await tx.studentFeeInstallment.findMany({
    where: {
      tenantId,
      feeInvoiceId,
      status: { not: "CANCELLED" },
    },
    select: { id: true },
  });

  if (linkedInstallments.length === 0) return;

  const now = new Date();
  let targetStatus: InstallmentStatus;

  if (isWaived) {
    targetStatus = "CANCELLED";
  } else if (newPaidAmount >= invoiceAmount && invoiceAmount > 0) {
    targetStatus = "PAID";
  } else if (newPaidAmount > 0) {
    targetStatus = "PARTIALLY_PAID";
  } else if (dueDate < now) {
    targetStatus = "OVERDUE";
  } else if (dueDate.toDateString() === now.toDateString()) {
    targetStatus = "DUE";
  } else {
    targetStatus = "UPCOMING";
  }

  await tx.studentFeeInstallment.updateMany({
    where: {
      id: { in: linkedInstallments.map((i) => i.id) },
      tenantId,
    },
    data: { status: targetStatus },
  });
}

/**
 * Idempotently records a PaymentTransaction & PaymentLedgerEntry for direct/offline
 * or payment-link settlements so `/platform/finance` reflects all student fee flows
 * without creating false Coachgenie payout liabilities.
 */
export async function recordInstituteDirectPaymentTransaction(
  tx: Prisma.TransactionClient,
  params: {
    tenantId: string;
    branchId: string | null;
    studentId: string;
    feeInvoiceId: string;
    amountPaise: number;
    paymentMethod: string;
    provider: string;
    providerPaymentId?: string | null;
    receiptNumber?: string | null;
    utr?: string | null;
    actorName?: string;
  },
) {
  const {
    tenantId,
    branchId,
    studentId,
    feeInvoiceId,
    amountPaise,
    paymentMethod,
    provider,
    providerPaymentId,
    receiptNumber,
    utr,
  } = params;

  // Idempotency guard against duplicate PaymentTransaction rows
  const dedupRef = providerPaymentId || receiptNumber;
  if (dedupRef) {
    const existing = await tx.paymentTransaction.findFirst({
      where: {
        tenantId,
        OR: [
          ...(providerPaymentId ? [{ providerPaymentId }] : []),
          ...(receiptNumber ? [{ receiptNumber }] : []),
        ],
      },
      select: { id: true },
    });
    if (existing) return existing;
  }

  const now = new Date();
  const created = await tx.paymentTransaction.create({
    data: {
      tenantId,
      branchId,
      studentId,
      feeInvoiceId,
      flowType: "STUDENT_FEE",
      routingMode: "STUDENT_TO_INSTITUTE_OWN",
      provider: provider.toUpperCase(),
      providerPaymentId: providerPaymentId || receiptNumber || null,
      receiptNumber: receiptNumber || null,
      amount: amountPaise,
      principalAmount: amountPaise,
      lateFee: 0,
      bounceCharge: 0,
      gatewayFee: 0,
      gatewayFeeGst: 0,
      platformFee: 0,
      invoiceGst: 0,
      netPayable: 0, // Direct to institute: zero Coachgenie payout liability
      currency: "INR",
      paymentMethod,
      status: "SUCCESS",
      reconciliationStatus: "RECONCILED",
      payoutStatus: "NOT_APPLICABLE",
      utr: utr || null,
      capturedAt: now,
      reconciledAt: now,
      metadata: {
        directInstituteCollection: true,
      },
    },
  });

  await tx.paymentLedgerEntry.create({
    data: {
      transactionId: created.id,
      tenantId,
      branchId,
      direction: "CREDIT",
      account: "STUDENT_RECEIVABLE",
      amount: amountPaise,
      currency: "INR",
      referenceType: "PAYMENT",
      referenceId: feeInvoiceId,
      description: `Direct institute collection via ${paymentMethod} (${receiptNumber || providerPaymentId || created.id})`,
      postedAt: now,
    },
  });

  return created;
}

/**
 * Idempotently creates Layer 1 PaymentReceipt, PaymentReceiptBalance, and PaymentAllocation
 * for payment paths that historically only wrote FeePayment / PaymentTransaction.
 */
export async function ensureReceiptAndAllocationForSettlement(
  tx: Prisma.TransactionClient,
  params: {
    tenantId: string;
    branchId: string | null;
    studentId: string;
    feeInvoiceId: string;
    amountPaise: number;
    method: string;
    provider: string;
    providerRef: string;
    merchantAccountKey?: string | null;
    receiptNumber: string;
    reference?: string | null;
    payerName: string;
    payerPhone?: string | null;
    payerEmail?: string | null;
  },
) {
  const {
    tenantId,
    branchId,
    studentId,
    feeInvoiceId,
    amountPaise,
    method,
    provider,
    providerRef,
    merchantAccountKey,
    receiptNumber,
    reference,
    payerName,
    payerPhone,
    payerEmail,
  } = params;

  const isManualChannel = provider === "cashier" || provider === "manual";
  const resolvedProviderRef = isManualChannel ? null : providerRef;
  const resolvedMerchantKey = isManualChannel
    ? null
    : (merchantAccountKey ?? (branchId ? `BRANCH:${branchId}` : `${provider.toUpperCase()}_DEFAULT`));

  const orConditions: Array<{ providerRef?: string; receiptNumber?: string }> = [{ receiptNumber }];
  if (resolvedProviderRef) {
    orConditions.unshift({ providerRef: resolvedProviderRef });
  }

  const existing = await tx.paymentReceipt.findFirst({
    where: {
      tenantId,
      OR: orConditions,
    },
    select: { id: true },
  });
  if (existing) return existing;

  const receipt = await tx.paymentReceipt.create({
    data: {
      tenantId,
      studentId,
      branchId,
      receiptNumber,
      amount: amountPaise,
      currency: "INR",
      method,
      reference: reference ?? providerRef,
      provider,
      providerRef: resolvedProviderRef,
      merchantAccountKey: resolvedMerchantKey,
      payerName,
      payerPhone: payerPhone ?? null,
      payerEmail: payerEmail ?? null,
    },
  });

  await tx.paymentReceiptBalance.create({
    data: {
      tenantId,
      receiptId: receipt.id,
      allocatedAmount: amountPaise,
      unappliedAmount: 0,
      status: "FULLY_ALLOCATED",
    },
  });

  await tx.paymentAllocation.create({
    data: {
      tenantId,
      receiptId: receipt.id,
      studentId,
      feeInvoiceId,
      amount: amountPaise,
    },
  });

  return receipt;
}
