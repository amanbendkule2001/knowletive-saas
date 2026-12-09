import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Building2, KeyRound, ShieldCheck, Trash2 } from "lucide-react";
import { db } from "@/lib/db";
import { requireTenantPermission } from "@/lib/rbac";
import { hasTenantPermission } from "@/lib/auth";
import { hasFeature } from "@/lib/entitlements";
import { removeStaffAction, updateStaffAction } from "@/actions/students";
import {
  assignMembershipBranchAction,
  removeMembershipBranchAction,
} from "@/actions/branches";
import { ActionForm } from "@/components/ui/action-form";
import { ConfirmButton } from "@/components/ui/client-bits";
import { Field, FormGrid } from "@/components/ui/form-field";
import {
  Avatar,
  Badge,
  Callout,
  Card,
  CardHeader,
  InfoRow,
  PageHeader,
  statusLabel,
  statusTone,
} from "@/components/ui/primitives";
import { date, timeAgo } from "@/lib/format";
import { PERMISSION_MAP } from "@/lib/catalog";

export const metadata = { title: "Staff member" };

export default async function StaffDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireTenantPermission("tenant.staff.read");
  const { id } = await params;

  const membership = await db.membership.findFirst({
    where: { id, tenantId: ctx.tenant.id },
    include: {
      user: true,
      role: { include: { permissions: true } },
      branch: { select: { id: true, name: true, code: true, branchType: true, isActive: true } },
      branchAssignments: {
        include: {
          branch: { select: { id: true, name: true, code: true, branchType: true, isActive: true } },
        },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  if (!membership) notFound();

  const [roles, activeBranches] = await Promise.all([
    db.role.findMany({
      where: { tenantId: ctx.tenant.id, scope: "TENANT" },
      orderBy: { name: "asc" },
    }),
    db.branch.findMany({
      where: { tenantId: ctx.tenant.id, isActive: true },
      select: { id: true, name: true, code: true, branchType: true },
      orderBy: [{ branchType: "asc" }, { name: "asc" }],
    }),
  ]);

  const canWrite = hasTenantPermission(ctx, "tenant.staff.write");
  const canManageBranches = hasTenantPermission(ctx, "tenant.settings.manage");
  const hasMultiCampus = hasFeature(ctx.tenant.subscription?.plan, "multi_campus");
  const isTenantWideMember =
    membership.isOwner ||
    membership.role.key === "INSTITUTE_ADMIN" ||
    membership.role.permissions.some((p) => p.permissionKey === "tenant.settings.manage");
  const activeAssignments = membership.branchAssignments.filter((a) => a.branch.isActive);
  const effectiveScopeLabel = isTenantWideMember
    ? "TENANT_WIDE"
    : activeAssignments.length > 0 || (membership.branch && membership.branch.isActive)
      ? "RESTRICTED"
      : "NO_ACCESS";
  const permissionGroups = membership.role.permissions.reduce<Record<string, string[]>>(
    (acc, permission) => {
      const def = PERMISSION_MAP.get(permission.permissionKey);
      const group = def?.group ?? "Other";
      (acc[group] ??= []).push(def?.label ?? permission.permissionKey);
      return acc;
    },
    {},
  );

  return (
    <div className="space-y-5">
      <Link
        href="/app/staff"
        className="inline-flex items-center gap-1.5 text-xs text-muted hover:text-[var(--text)]"
      >
        <ArrowLeft className="size-3.5" /> All staff
      </Link>

      <PageHeader
        eyebrow={membership.isOwner ? "Institute owner" : membership.role.name}
        title={membership.user.name}
        description={`${membership.user.email}${membership.phone ? ` · ${membership.phone}` : ""}`}
        actions={
          <>
            <Badge tone={statusTone(membership.status)}>{statusLabel(membership.status)}</Badge>
            {canWrite && !membership.isOwner && (
              <form action={removeStaffAction}>
                <input type="hidden" name="membershipId" value={membership.id} />
                <ConfirmButton
                  className="btn btn-danger-soft"
                  message={`Remove ${membership.user.name} from this institute? They lose access immediately. Their login stays intact for other institutes.`}
                >
                  <Trash2 className="size-3.5" /> Remove access
                </ConfirmButton>
              </form>
            )}
          </>
        }
      />

      {membership.isOwner && (
        <Callout tone="info" title="Protected owner account" icon={<KeyRound className="size-4" />}>
          The institute owner keeps the Institute Admin role and must stay active. Transfer of ownership
          is handled by the platform team.
        </Callout>
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_1.3fr]">
        <div className="space-y-4">
          <Card>
            <CardHeader title="Account" />
            <div className="flex items-center gap-3 px-4 py-4">
              <Avatar name={membership.user.name} color={membership.user.avatarColor} size={48} />
              <div className="min-w-0">
                <p className="truncate font-semibold">{membership.user.name}</p>
                <p className="truncate text-[11px] text-muted">{membership.user.email}</p>
              </div>
            </div>
            <div className="divide-y divide-[var(--border)] px-4 py-1">
              <InfoRow label="Role">{membership.role.name}</InfoRow>
              <InfoRow label="Designation">{membership.designation ?? "—"}</InfoRow>
              <InfoRow label="Employee no.">{membership.employeeNo ?? "—"}</InfoRow>
              <InfoRow label="Joined">{date(membership.createdAt)}</InfoRow>
              <InfoRow label="Last sign-in">
                {membership.user.lastLoginAt ? timeAgo(membership.user.lastLoginAt) : "Never"}
              </InfoRow>
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Effective permissions"
              description={`${membership.role.permissions.length} granted by ${membership.role.name}`}
            />
            <div className="space-y-3 p-4">
              {Object.entries(permissionGroups).map(([group, permissions]) => (
                <div key={group}>
                  <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--muted-2)]">
                    {group}
                  </p>
                  <div className="flex flex-wrap gap-1">
                    {permissions.map((label) => (
                      <Badge key={label} tone="neutral">
                        {label}
                      </Badge>
                    ))}
                  </div>
                </div>
              ))}
              {membership.role.permissions.length === 0 && (
                <p className="text-xs text-muted">No permissions granted. This member cannot access any module.</p>
              )}
            </div>
          </Card>
        </div>

        {canWrite && (
          <Card>
            <CardHeader
              title="Change access"
              description="Role changes take effect on the member's next request."
              action={<ShieldCheck className="size-4 text-[var(--muted)]" />}
            />
            <div className="p-4">
              <ActionForm
                action={updateStaffAction}
                submitLabel="Save access"
                pendingLabel="Saving…"
                cancelHref="/app/staff"
              >
                <input type="hidden" name="membershipId" value={membership.id} />
                <FormGrid>
                  <Field label="Role" htmlFor="roleId" required>
                    <select
                      id="roleId"
                      name="roleId"
                      className="select"
                      defaultValue={membership.roleId}
                      disabled={membership.isOwner}
                    >
                      <optgroup label="Staff & Faculty Roles">
                        {roles
                          .filter((r) => !["PARENT", "STUDENT"].includes(r.key))
                          .map((role) => (
                            <option key={role.id} value={role.id}>
                              {role.name}
                            </option>
                          ))}
                      </optgroup>
                      <optgroup label="Portal Accounts">
                        {roles
                          .filter((r) => ["PARENT", "STUDENT"].includes(r.key))
                          .map((role) => (
                            <option key={role.id} value={role.id}>
                              {role.name}
                            </option>
                          ))}
                      </optgroup>
                    </select>
                    {membership.isOwner && <input type="hidden" name="roleId" value={membership.roleId} />}
                  </Field>
                  <Field label="Status" htmlFor="status">
                    <select
                      id="status"
                      name="status"
                      className="select"
                      defaultValue={membership.status === "SUSPENDED" ? "SUSPENDED" : "ACTIVE"}
                      disabled={membership.isOwner}
                    >
                      <option value="ACTIVE">Active</option>
                      <option value="SUSPENDED">Suspended</option>
                    </select>
                    {membership.isOwner && <input type="hidden" name="status" value="ACTIVE" />}
                  </Field>
                  <Field label="Designation" htmlFor="designation">
                    <input
                      id="designation"
                      name="designation"
                      className="input"
                      defaultValue={membership.designation ?? ""}
                    />
                  </Field>
                  <Field label="Phone" htmlFor="phone">
                    <input
                      id="phone"
                      name="phone"
                      type="tel"
                      className="input"
                      defaultValue={membership.phone ?? ""}
                    />
                  </Field>
                </FormGrid>
              </ActionForm>
            </div>
          </Card>
        )}
      </div>

      {/* Multi-Branch Access Assignment */}
      <Card>
        <CardHeader
          title="Branch & campus access"
          description="Control which campuses this member can view and manage."
          action={
            <div className="flex items-center gap-2">
              <Badge
                tone={
                  effectiveScopeLabel === "TENANT_WIDE"
                    ? "brand"
                    : effectiveScopeLabel === "RESTRICTED"
                      ? "success"
                      : "warning"
                }
              >
                <Building2 className="size-3" /> {effectiveScopeLabel}
              </Badge>
            </div>
          }
        />
        <div className="space-y-4 p-4">
          {!hasMultiCampus ? (
            <Callout tone="info" title="Multi-campus plan feature required">
              Your current subscription plan does not include the <strong>Multi-campus</strong> feature.{" "}
              <Link href="/app/billing" className="underline">
                Upgrade in Billing
              </Link>{" "}
              to configure per-branch staff access.
            </Callout>
          ) : isTenantWideMember ? (
            <Callout tone="info" title="Institute-wide access (TENANT_WIDE)">
              This member has <strong>{membership.role.name}</strong> authority (Owner, Institute Admin,
              or <span className="font-mono text-xs">tenant.settings.manage</span>), which grants{" "}
              <strong>TENANT_WIDE</strong> access across all active campuses automatically. Per-branch
              restrictions cannot override institute-wide authority.
            </Callout>
          ) : (
            <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">
                    Assigned branches ({membership.branchAssignments.length})
                  </h3>
                </div>

                {membership.branchAssignments.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[var(--border)] p-4 text-xs text-muted">
                    {membership.branch ? (
                      <span>
                        Using legacy single-branch assignment:{" "}
                        <strong className="text-foreground">
                          {membership.branch.name} ({membership.branch.code})
                        </strong>
                        . Add an explicit branch assignment on the right to manage scope mode.
                      </span>
                    ) : (
                      <span>
                        No branches assigned (<strong>NO_ACCESS</strong>). Branch-scoped operations
                        are blocked until at least one active branch is assigned.
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">
                    {membership.branchAssignments.map((assignment) => (
                      <div
                        key={assignment.id}
                        className="flex flex-wrap items-center justify-between gap-3 p-3 text-xs"
                      >
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-foreground">
                              {assignment.branch.name}
                            </span>
                            <span className="font-mono text-[11px] text-muted">
                              [{assignment.branch.code}]
                            </span>
                            <Badge tone="brand">{assignment.scopeMode}</Badge>
                            {!assignment.branch.isActive && <Badge tone="danger">Inactive</Badge>}
                          </div>
                          <p className="text-[11px] text-muted">
                            {assignment.scopeMode === "BRANCH_AND_DESCENDANTS"
                              ? "Includes this campus and all active descendant sub-branches"
                              : "Restricted strictly to this exact campus"}
                          </p>
                        </div>

                        {canManageBranches && (
                          <ActionForm
                            action={removeMembershipBranchAction}
                            submitLabel="Remove"
                            pendingLabel="Removing…"
                            variant="danger"
                          >
                            <input type="hidden" name="membershipId" value={membership.id} />
                            <input type="hidden" name="branchId" value={assignment.branchId} />
                          </ActionForm>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">
                  Assign or update branch access
                </h3>
                {!canManageBranches ? (
                  <p className="text-xs text-muted">
                    Managing staff branch assignments requires the{" "}
                    <span className="font-mono">tenant.settings.manage</span> permission.
                  </p>
                ) : activeBranches.length === 0 ? (
                  <p className="text-xs text-muted">
                    No active campuses found.{" "}
                    <Link href="/app/branches" className="link">
                      Create a branch first
                    </Link>
                    .
                  </p>
                ) : (
                  <ActionForm
                    action={assignMembershipBranchAction}
                    submitLabel="Assign branch"
                    pendingLabel="Assigning…"
                  >
                    <input type="hidden" name="membershipId" value={membership.id} />
                    <Field label="Campus / Branch" htmlFor="branchId" required>
                      <select id="branchId" name="branchId" className="select" required>
                        <option value="">Choose a branch</option>
                        {activeBranches.map((branch) => (
                          <option key={branch.id} value={branch.id}>
                            {branch.name} ({branch.code}) · {branch.branchType}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field
                      label="Scope mode"
                      htmlFor="scopeMode"
                      required
                      hint="TENANT_WIDE cannot be granted via branch assignment; it is derived strictly from Owner / Institute Admin authority."
                    >
                      <select id="scopeMode" name="scopeMode" className="select" defaultValue="EXACT_BRANCH">
                        <option value="EXACT_BRANCH">EXACT_BRANCH — Only this branch</option>
                        <option value="BRANCH_AND_DESCENDANTS">
                          BRANCH_AND_DESCENDANTS — Branch &amp; all sub-branches
                        </option>
                        <option value="TENANT_WIDE" disabled>
                          TENANT_WIDE — Role-derived only (Owner / Institute Admin)
                        </option>
                      </select>
                    </Field>
                  </ActionForm>
                )}
              </div>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
