-- CreateEnum
CREATE TYPE "TopUpType" AS ENUM ('STUDENTS', 'STAFF', 'AI_CREDITS', 'NOTIFICATIONS');

-- CreateEnum
CREATE TYPE "TopUpStatus" AS ENUM ('ACTIVE', 'EXPIRED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PaymentRoutingMode" AS ENUM ('STUDENT_TO_PLATFORM_RAZORPAY', 'STUDENT_TO_INSTITUTE_OWN', 'STUDENT_TO_JODO_PLATFORM');

-- CreateEnum
CREATE TYPE "PaymentFlowType" AS ENUM ('SAAS_SUBSCRIPTION', 'STUDENT_FEE');

-- CreateEnum
CREATE TYPE "ReconciliationStatus" AS ENUM ('UNRECONCILED', 'RECONCILED', 'DISCREPANCY', 'PENDING_REVIEW');

-- CreateEnum
CREATE TYPE "PaymentTxStatus" AS ENUM ('PENDING', 'AUTHORIZED', 'CAPTURED', 'SUCCESS', 'FAILED', 'REFUNDED', 'PARTIALLY_REFUNDED');

-- CreateEnum
CREATE TYPE "FeeStructureStatus" AS ENUM ('DRAFT', 'ACTIVE', 'ARCHIVED');

-- DropForeignKey
ALTER TABLE "FeePaymentLink" DROP CONSTRAINT "FeePaymentLink_branchId_fkey";

-- DropForeignKey
ALTER TABLE "Lead" DROP CONSTRAINT "Lead_tenantId_branchId_fkey";

-- DropIndex
DROP INDEX "Branch_tenantId_collectorCode_idx";

-- DropIndex
DROP INDEX "BranchReconciliationAudit_tenantId_idx";

-- DropIndex
DROP INDEX "BranchReconciliationAudit_tenantId_newBranchId_idx";

-- DropIndex
DROP INDEX "BranchReconciliationAudit_tenantId_reconciledById_idx";

-- DropIndex
DROP INDEX "CreditTransferJournal_tenantId_requestId_key";

-- DropIndex
DROP INDEX "Membership_branchId_idx";

-- DropIndex
DROP INDEX "MembershipBranch_tenantId_idx";

-- DropIndex
DROP INDEX "MembershipBranch_tenantId_scopeMode_idx";

-- DropIndex
DROP INDEX "Student_branchId_idx";

-- AlterTable
ALTER TABLE "Branch" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "BranchPayout" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "CopilotThread" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "DemoFeeInstallment" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "DemoFeePlan" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "DemoPaymentSession" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "FeeInvoice" ADD COLUMN     "academicYearId" TEXT,
ADD COLUMN     "adjustmentAmount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "classId" TEXT,
ADD COLUMN     "discountAmount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "feeStructureId" TEXT,
ADD COLUMN     "lateFeeAmount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "lateFeeAppliedAt" TIMESTAMP(3),
ADD COLUMN     "lineItems" JSONB,
ADD COLUMN     "subtotalAmount" INTEGER,
ADD COLUMN     "taxAmount" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "GuardianConsent" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "MembershipBranch" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "PaymentCollectorRoute" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "PaymentProviderConfig" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "Role" ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "isLocked" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "StudentFeeInstallment" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "StudentFeePlan" ADD COLUMN     "adjustmentReason" TEXT,
ADD COLUMN     "approvedAdjustment" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "assignedBranchType" TEXT,
ADD COLUMN     "classId" TEXT,
ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "discountType" TEXT NOT NULL DEFAULT 'FIXED',
ADD COLUMN     "feeStructureId" TEXT,
ADD COLUMN     "scholarshipAmount" INTEGER NOT NULL DEFAULT 0,
ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "TenantSubscription" ADD COLUMN     "cancellationDate" TIMESTAMP(3),
ADD COLUMN     "gracePeriodEnd" TIMESTAMP(3),
ADD COLUMN     "isTrial" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "pendingBillingCycle" "BillingCycle",
ADD COLUMN     "pendingPlanId" TEXT,
ADD COLUMN     "scheduledChangeDate" TIMESTAMP(3),
ADD COLUMN     "trialStartDate" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "WebhookEvent" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- CreateTable
CREATE TABLE "SubscriptionChangeHistory" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "fromPlanId" TEXT,
    "toPlanId" TEXT NOT NULL,
    "fromBillingCycle" "BillingCycle",
    "toBillingCycle" "BillingCycle" NOT NULL DEFAULT 'MONTHLY',
    "changeType" TEXT NOT NULL,
    "scheduledFor" TIMESTAMP(3),
    "appliedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "notes" TEXT,
    "requestedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SubscriptionChangeHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SubscriptionTopUp" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "type" "TopUpType" NOT NULL,
    "name" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "pricePaise" INTEGER NOT NULL DEFAULT 0,
    "status" "TopUpStatus" NOT NULL DEFAULT 'ACTIVE',
    "validFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "validUntil" TIMESTAMP(3),
    "idempotencyKey" TEXT,
    "invoiceId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SubscriptionTopUp_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentTransaction" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "branchId" TEXT,
    "studentId" TEXT,
    "invoiceId" TEXT,
    "feeInvoiceId" TEXT,
    "flowType" "PaymentFlowType" NOT NULL DEFAULT 'STUDENT_FEE',
    "routingMode" "PaymentRoutingMode" NOT NULL DEFAULT 'STUDENT_TO_PLATFORM_RAZORPAY',
    "provider" TEXT NOT NULL,
    "providerOrderId" TEXT,
    "providerPaymentId" TEXT,
    "providerSignature" TEXT,
    "amount" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "status" "PaymentTxStatus" NOT NULL DEFAULT 'PENDING',
    "paymentMethod" TEXT,
    "principalAmount" INTEGER NOT NULL DEFAULT 0,
    "lateFee" INTEGER NOT NULL DEFAULT 0,
    "bounceCharge" INTEGER NOT NULL DEFAULT 0,
    "gatewayFee" INTEGER NOT NULL DEFAULT 0,
    "gatewayFeeGst" INTEGER NOT NULL DEFAULT 0,
    "platformFee" INTEGER NOT NULL DEFAULT 0,
    "invoiceGst" INTEGER NOT NULL DEFAULT 0,
    "netPayable" INTEGER NOT NULL DEFAULT 0,
    "utr" TEXT,
    "reconciliationStatus" "ReconciliationStatus" NOT NULL DEFAULT 'UNRECONCILED',
    "payoutStatus" TEXT NOT NULL DEFAULT 'UNPAID',
    "payoutId" TEXT,
    "receiptNumber" TEXT,
    "receiptUrl" TEXT,
    "failureCode" TEXT,
    "failureReason" TEXT,
    "capturedAt" TIMESTAMP(3),
    "settledAt" TIMESTAMP(3),
    "reconciledAt" TIMESTAMP(3),
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InstitutePaymentSettings" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "defaultRoutingMode" "PaymentRoutingMode" NOT NULL DEFAULT 'STUDENT_TO_PLATFORM_RAZORPAY',
    "enabledPaymentMethods" JSONB,
    "gatewayProvider" TEXT NOT NULL DEFAULT 'RAZORPAY',
    "platformFeeType" TEXT NOT NULL DEFAULT 'PERCENTAGE',
    "platformFeeRate" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "lateFeeEnabled" BOOLEAN NOT NULL DEFAULT false,
    "lateFeeEffectiveFrom" TIMESTAMP(3),
    "lateFeeType" TEXT NOT NULL DEFAULT 'FIXED',
    "lateFeeAmount" INTEGER NOT NULL DEFAULT 0,
    "lateFeeGraceDays" INTEGER NOT NULL DEFAULT 7,
    "maxLateFee" INTEGER,
    "bounceCharge" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InstitutePaymentSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeeHead" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FeeHead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeeStructure" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "academicYearId" TEXT,
    "classId" TEXT,
    "branchId" TEXT,
    "studentGroup" TEXT,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT,
    "status" "FeeStructureStatus" NOT NULL DEFAULT 'DRAFT',
    "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effectiveTo" TIMESTAMP(3),
    "defaultDiscountType" TEXT NOT NULL DEFAULT 'NONE',
    "defaultDiscountValue" INTEGER NOT NULL DEFAULT 0,
    "scholarshipName" TEXT,
    "concessionNotes" TEXT,
    "lateFeeApplicable" BOOLEAN NOT NULL DEFAULT true,
    "lateFeeOverrideType" TEXT,
    "lateFeeOverrideAmount" INTEGER,
    "totalGrossAmount" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FeeStructure_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeeStructureItem" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "feeStructureId" TEXT NOT NULL,
    "feeHeadId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "frequency" TEXT NOT NULL DEFAULT 'ONE_TIME',
    "isOptional" BOOLEAN NOT NULL DEFAULT false,
    "isTaxable" BOOLEAN NOT NULL DEFAULT false,
    "taxRateBps" INTEGER NOT NULL DEFAULT 0,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FeeStructureItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LateFeeAccrualLog" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "feeInvoiceId" TEXT NOT NULL,
    "installmentId" TEXT,
    "accrualKey" TEXT NOT NULL,
    "amountAdded" INTEGER NOT NULL,
    "previousLateFee" INTEGER NOT NULL,
    "newLateFee" INTEGER NOT NULL,
    "ruleSnapshot" JSONB NOT NULL,
    "appliedById" TEXT,
    "appliedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LateFeeAccrualLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentLedgerEntry" (
    "id" TEXT NOT NULL,
    "transactionId" TEXT,
    "tenantId" TEXT NOT NULL,
    "branchId" TEXT,
    "direction" TEXT NOT NULL,
    "account" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "referenceType" TEXT NOT NULL,
    "referenceId" TEXT,
    "description" TEXT NOT NULL,
    "postedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "metadata" JSONB,

    CONSTRAINT "PaymentLedgerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SubscriptionChangeHistory_tenantId_idx" ON "SubscriptionChangeHistory"("tenantId");

-- CreateIndex
CREATE INDEX "SubscriptionChangeHistory_subscriptionId_idx" ON "SubscriptionChangeHistory"("subscriptionId");

-- CreateIndex
CREATE INDEX "SubscriptionChangeHistory_status_idx" ON "SubscriptionChangeHistory"("status");

-- CreateIndex
CREATE UNIQUE INDEX "SubscriptionTopUp_idempotencyKey_key" ON "SubscriptionTopUp"("idempotencyKey");

-- CreateIndex
CREATE INDEX "SubscriptionTopUp_tenantId_status_idx" ON "SubscriptionTopUp"("tenantId", "status");

-- CreateIndex
CREATE INDEX "SubscriptionTopUp_subscriptionId_type_idx" ON "SubscriptionTopUp"("subscriptionId", "type");

-- CreateIndex
CREATE INDEX "PaymentTransaction_tenantId_createdAt_idx" ON "PaymentTransaction"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "PaymentTransaction_tenantId_flowType_status_idx" ON "PaymentTransaction"("tenantId", "flowType", "status");

-- CreateIndex
CREATE INDEX "PaymentTransaction_provider_providerPaymentId_idx" ON "PaymentTransaction"("provider", "providerPaymentId");

-- CreateIndex
CREATE INDEX "PaymentTransaction_providerOrderId_idx" ON "PaymentTransaction"("providerOrderId");

-- CreateIndex
CREATE INDEX "PaymentTransaction_routingMode_status_idx" ON "PaymentTransaction"("routingMode", "status");

-- CreateIndex
CREATE INDEX "PaymentTransaction_feeInvoiceId_idx" ON "PaymentTransaction"("feeInvoiceId");

-- CreateIndex
CREATE INDEX "PaymentTransaction_invoiceId_idx" ON "PaymentTransaction"("invoiceId");

-- CreateIndex
CREATE INDEX "PaymentTransaction_studentId_idx" ON "PaymentTransaction"("studentId");

-- CreateIndex
CREATE UNIQUE INDEX "InstitutePaymentSettings_tenantId_key" ON "InstitutePaymentSettings"("tenantId");

-- CreateIndex
CREATE INDEX "InstitutePaymentSettings_tenantId_idx" ON "InstitutePaymentSettings"("tenantId");

-- CreateIndex
CREATE INDEX "FeeHead_tenantId_isActive_idx" ON "FeeHead"("tenantId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "FeeHead_tenantId_key_key" ON "FeeHead"("tenantId", "key");

-- CreateIndex
CREATE INDEX "FeeStructure_tenantId_status_idx" ON "FeeStructure"("tenantId", "status");

-- CreateIndex
CREATE INDEX "FeeStructure_tenantId_academicYearId_classId_idx" ON "FeeStructure"("tenantId", "academicYearId", "classId");

-- CreateIndex
CREATE INDEX "FeeStructure_tenantId_branchId_idx" ON "FeeStructure"("tenantId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "FeeStructure_tenantId_id_key" ON "FeeStructure"("tenantId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "FeeStructure_tenantId_code_version_key" ON "FeeStructure"("tenantId", "code", "version");

-- CreateIndex
CREATE INDEX "FeeStructureItem_tenantId_feeStructureId_idx" ON "FeeStructureItem"("tenantId", "feeStructureId");

-- CreateIndex
CREATE INDEX "FeeStructureItem_feeHeadId_idx" ON "FeeStructureItem"("feeHeadId");

-- CreateIndex
CREATE INDEX "LateFeeAccrualLog_tenantId_feeInvoiceId_idx" ON "LateFeeAccrualLog"("tenantId", "feeInvoiceId");

-- CreateIndex
CREATE INDEX "LateFeeAccrualLog_tenantId_appliedAt_idx" ON "LateFeeAccrualLog"("tenantId", "appliedAt");

-- CreateIndex
CREATE UNIQUE INDEX "LateFeeAccrualLog_tenantId_accrualKey_key" ON "LateFeeAccrualLog"("tenantId", "accrualKey");

-- CreateIndex
CREATE INDEX "PaymentLedgerEntry_tenantId_postedAt_idx" ON "PaymentLedgerEntry"("tenantId", "postedAt");

-- CreateIndex
CREATE INDEX "PaymentLedgerEntry_transactionId_idx" ON "PaymentLedgerEntry"("transactionId");

-- CreateIndex
CREATE INDEX "PaymentLedgerEntry_tenantId_account_idx" ON "PaymentLedgerEntry"("tenantId", "account");

-- CreateIndex
CREATE UNIQUE INDEX "CreditTransferJournal_requestId_key" ON "CreditTransferJournal"("requestId");

-- CreateIndex
CREATE UNIQUE INDEX "CreditTransferRequest_journalId_key" ON "CreditTransferRequest"("journalId");

-- CreateIndex
CREATE INDEX "FeeInvoice_tenantId_feeStructureId_idx" ON "FeeInvoice"("tenantId", "feeStructureId");

-- CreateIndex
CREATE INDEX "FeeInvoice_tenantId_academicYearId_idx" ON "FeeInvoice"("tenantId", "academicYearId");

-- CreateIndex
CREATE INDEX "FeeInvoice_tenantId_classId_idx" ON "FeeInvoice"("tenantId", "classId");

-- CreateIndex
CREATE INDEX "Student_tenantId_branchId_idx" ON "Student"("tenantId", "branchId");

-- CreateIndex
CREATE INDEX "StudentFeePlan_tenantId_feeStructureId_idx" ON "StudentFeePlan"("tenantId", "feeStructureId");

-- CreateIndex
CREATE INDEX "StudentFeePlan_tenantId_academicYearId_idx" ON "StudentFeePlan"("tenantId", "academicYearId");

-- CreateIndex
CREATE INDEX "StudentFeePlan_tenantId_classId_idx" ON "StudentFeePlan"("tenantId", "classId");

-- CreateIndex
CREATE INDEX "TenantSubscription_pendingPlanId_idx" ON "TenantSubscription"("pendingPlanId");

-- CreateIndex
CREATE INDEX "TenantSubscription_scheduledChangeDate_idx" ON "TenantSubscription"("scheduledChangeDate");

-- AddForeignKey
ALTER TABLE "TenantSubscription" ADD CONSTRAINT "TenantSubscription_pendingPlanId_fkey" FOREIGN KEY ("pendingPlanId") REFERENCES "Plan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubscriptionChangeHistory" ADD CONSTRAINT "SubscriptionChangeHistory_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubscriptionChangeHistory" ADD CONSTRAINT "SubscriptionChangeHistory_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "TenantSubscription"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubscriptionChangeHistory" ADD CONSTRAINT "SubscriptionChangeHistory_fromPlanId_fkey" FOREIGN KEY ("fromPlanId") REFERENCES "Plan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubscriptionChangeHistory" ADD CONSTRAINT "SubscriptionChangeHistory_toPlanId_fkey" FOREIGN KEY ("toPlanId") REFERENCES "Plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubscriptionTopUp" ADD CONSTRAINT "SubscriptionTopUp_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubscriptionTopUp" ADD CONSTRAINT "SubscriptionTopUp_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "TenantSubscription"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeePaymentLink" ADD CONSTRAINT "FeePaymentLink_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "FeeInvoice" ADD CONSTRAINT "FeeInvoice_feeStructureId_fkey" FOREIGN KEY ("feeStructureId") REFERENCES "FeeStructure"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeeInvoice" ADD CONSTRAINT "FeeInvoice_academicYearId_fkey" FOREIGN KEY ("academicYearId") REFERENCES "AcademicYear"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeeInvoice" ADD CONSTRAINT "FeeInvoice_classId_fkey" FOREIGN KEY ("classId") REFERENCES "ClassLevel"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_tenantId_branchId_fkey" FOREIGN KEY ("tenantId", "branchId") REFERENCES "Branch"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentFeePlan" ADD CONSTRAINT "StudentFeePlan_academicYearId_fkey" FOREIGN KEY ("academicYearId") REFERENCES "AcademicYear"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentFeePlan" ADD CONSTRAINT "StudentFeePlan_classId_fkey" FOREIGN KEY ("classId") REFERENCES "ClassLevel"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentFeePlan" ADD CONSTRAINT "StudentFeePlan_feeStructureId_fkey" FOREIGN KEY ("feeStructureId") REFERENCES "FeeStructure"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentTransaction" ADD CONSTRAINT "PaymentTransaction_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentTransaction" ADD CONSTRAINT "PaymentTransaction_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentTransaction" ADD CONSTRAINT "PaymentTransaction_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentTransaction" ADD CONSTRAINT "PaymentTransaction_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentTransaction" ADD CONSTRAINT "PaymentTransaction_feeInvoiceId_fkey" FOREIGN KEY ("feeInvoiceId") REFERENCES "FeeInvoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InstitutePaymentSettings" ADD CONSTRAINT "InstitutePaymentSettings_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeeHead" ADD CONSTRAINT "FeeHead_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeeStructure" ADD CONSTRAINT "FeeStructure_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeeStructure" ADD CONSTRAINT "FeeStructure_academicYearId_fkey" FOREIGN KEY ("academicYearId") REFERENCES "AcademicYear"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeeStructure" ADD CONSTRAINT "FeeStructure_classId_fkey" FOREIGN KEY ("classId") REFERENCES "ClassLevel"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeeStructure" ADD CONSTRAINT "FeeStructure_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeeStructureItem" ADD CONSTRAINT "FeeStructureItem_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeeStructureItem" ADD CONSTRAINT "FeeStructureItem_feeStructureId_fkey" FOREIGN KEY ("feeStructureId") REFERENCES "FeeStructure"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeeStructureItem" ADD CONSTRAINT "FeeStructureItem_feeHeadId_fkey" FOREIGN KEY ("feeHeadId") REFERENCES "FeeHead"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LateFeeAccrualLog" ADD CONSTRAINT "LateFeeAccrualLog_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LateFeeAccrualLog" ADD CONSTRAINT "LateFeeAccrualLog_feeInvoiceId_fkey" FOREIGN KEY ("feeInvoiceId") REFERENCES "FeeInvoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentLedgerEntry" ADD CONSTRAINT "PaymentLedgerEntry_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentLedgerEntry" ADD CONSTRAINT "PaymentLedgerEntry_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentLedgerEntry" ADD CONSTRAINT "PaymentLedgerEntry_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "PaymentTransaction"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- RenameIndex
ALTER INDEX "CreditTransferSourceAllocation_tenantId_journalId_sourceReceipt" RENAME TO "CreditTransferSourceAllocation_tenantId_journalId_sourceRec_key";

-- RenameIndex
ALTER INDEX "GuardianConsent_tenantId_sourceStudentId_destinationStudentId_i" RENAME TO "GuardianConsent_tenantId_sourceStudentId_destinationStudent_idx";

-- RenameIndex
ALTER INDEX "PaymentProviderConfig_tenantId_branchId_provider_environment_ke" RENAME TO "PaymentProviderConfig_tenantId_branchId_provider_environmen_key";
