"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, AlertTriangle, CheckCircle2, Loader2, Pencil, X } from "lucide-react";
import { updateBranchHierarchyAction } from "@/actions/branches";
import type { FormState } from "@/lib/validation";
import { Field, FormGrid } from "@/components/ui/form-field";

export interface BranchOptionItem {
  id: string;
  name: string;
  code: string;
  branchType: "MAIN" | "SUB_BRANCH";
  parentBranchId: string | null;
  collectorCode: string | null;
  isActive: boolean;
}

function collectDescendantIds(branchId: string, allBranches: BranchOptionItem[]): Set<string> {
  const childrenMap = new Map<string, string[]>();
  for (const b of allBranches) {
    if (b.parentBranchId) {
      const list = childrenMap.get(b.parentBranchId) ?? [];
      list.push(b.id);
      childrenMap.set(b.parentBranchId, list);
    }
  }
  const descendants = new Set<string>();
  const queue = [...(childrenMap.get(branchId) ?? [])];
  while (queue.length > 0) {
    const id = queue.shift()!;
    if (descendants.has(id)) continue;
    descendants.add(id);
    for (const child of childrenMap.get(id) ?? []) {
      if (!descendants.has(child)) queue.push(child);
    }
  }
  return descendants;
}

export function BranchEditPanel({
  branch,
  allBranches,
}: {
  branch: BranchOptionItem;
  allBranches: BranchOptionItem[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(branch.name);
  const [code, setCode] = useState(branch.code);
  const [collectorCode, setCollectorCode] = useState(branch.collectorCode ?? "");
  const [branchType, setBranchType] = useState<"MAIN" | "SUB_BRANCH">(branch.branchType);
  const [parentBranchId, setParentBranchId] = useState(branch.parentBranchId ?? "none");
  const [hierarchyConfirmed, setHierarchyConfirmed] = useState(false);
  const [clientError, setClientError] = useState<string | null>(null);

  const [state, formAction, pending] = useActionState<FormState, FormData>(
    updateBranchHierarchyAction,
    {},
  );

  const descendantIds = useMemo(
    () => collectDescendantIds(branch.id, allBranches),
    [branch.id, allBranches],
  );

  const eligibleParents = useMemo(
    () =>
      allBranches.filter(
        (candidate) =>
          candidate.isActive &&
          candidate.id !== branch.id &&
          !descendantIds.has(candidate.id),
      ),
    [allBranches, branch.id, descendantIds],
  );

  const initialParent = branch.parentBranchId ?? "none";
  const hierarchyChanged =
    parentBranchId !== initialParent || branchType !== branch.branchType;

  useEffect(() => {
    if (state?.success) {
      router.refresh();
    }
  }, [state?.success, router]);

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    setClientError(null);
    const trimmedName = name.trim();
    const trimmedCode = code.trim().toUpperCase();

    if (trimmedName.length < 2) {
      e.preventDefault();
      setClientError("Branch name must be at least 2 characters.");
      return;
    }
    if (trimmedCode.length < 2) {
      e.preventDefault();
      setClientError("Branch code must be at least 2 characters.");
      return;
    }
    if (parentBranchId === branch.id || descendantIds.has(parentBranchId)) {
      e.preventDefault();
      setClientError("Invalid parent branch: cannot reparent a branch under itself or a descendant.");
      return;
    }
    if (branchType === "SUB_BRANCH" && parentBranchId === "none") {
      e.preventDefault();
      setClientError("Select a parent campus when setting Branch Type to Sub-Branch.");
      return;
    }
    if (branchType === "MAIN" && parentBranchId !== "none") {
      e.preventDefault();
      setClientError("A Main Campus cannot have a parent branch. Clear Parent Branch or choose Sub-Branch.");
      return;
    }
    if (hierarchyChanged && !hierarchyConfirmed) {
      e.preventDefault();
      setClientError("Please confirm the hierarchy change before saving.");
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => {
          setName(branch.name);
          setCode(branch.code);
          setCollectorCode(branch.collectorCode ?? "");
          setBranchType(branch.branchType);
          setParentBranchId(branch.parentBranchId ?? "none");
          setHierarchyConfirmed(false);
          setClientError(null);
          setOpen(true);
        }}
        className="btn btn-secondary btn-sm"
      >
        <Pencil className="size-3.5" /> Edit / Hierarchy
      </button>
    );
  }

  const displayError = clientError || state?.error;

  return (
    <div className="mt-3 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-4 text-left">
      <div className="mb-3 flex items-center justify-between border-b border-[var(--border)] pb-2.5">
        <div>
          <h4 className="text-xs font-bold text-foreground">
            Edit Branch &amp; Hierarchy · {branch.name}
          </h4>
          <p className="text-[11px] text-muted">
            Updates details and campus hierarchy atomically via server validation.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="btn btn-ghost btn-sm"
          aria-label="Close branch editor"
        >
          <X className="size-3.5" /> Close
        </button>
      </div>

      <form action={formAction} onSubmit={handleSubmit} className="space-y-3" noValidate>
        <input type="hidden" name="branchId" value={branch.id} />

        {displayError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-[color-mix(in_srgb,var(--danger)_30%,transparent)] bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]"
          >
            <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
            <span>{displayError}</span>
          </div>
        )}

        {state?.success && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-lg border border-[color-mix(in_srgb,var(--success)_30%,transparent)] bg-[var(--success-soft)] px-3 py-2 text-xs text-[var(--success)]"
          >
            <CheckCircle2 className="mt-0.5 size-3.5 shrink-0" />
            <span>{state.success}</span>
          </div>
        )}

        <FormGrid>
          <Field label="Branch Name" htmlFor={`edit-name-${branch.id}`} required>
            <input
              id={`edit-name-${branch.id}`}
              name="name"
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </Field>

          <Field label="Branch Code" htmlFor={`edit-code-${branch.id}`} required>
            <input
              id={`edit-code-${branch.id}`}
              name="code"
              className="input font-mono uppercase"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              required
            />
          </Field>

          <Field label="Jodo Collector Code" htmlFor={`edit-collector-${branch.id}`}>
            <input
              id={`edit-collector-${branch.id}`}
              name="collectorCode"
              className="input font-mono"
              value={collectorCode}
              onChange={(e) => setCollectorCode(e.target.value.toUpperCase())}
              placeholder="COL-ORG-NORTH"
            />
          </Field>

          <Field label="Branch Type" htmlFor={`edit-type-${branch.id}`} required>
            <select
              id={`edit-type-${branch.id}`}
              name="branchType"
              className="select"
              value={branchType}
              onChange={(e) => {
                const next = e.target.value === "SUB_BRANCH" ? "SUB_BRANCH" : "MAIN";
                setBranchType(next);
                setHierarchyConfirmed(false);
                if (next === "MAIN") {
                  setParentBranchId("none");
                }
              }}
            >
              <option value="MAIN">Main Campus (Independent)</option>
              <option value="SUB_BRANCH">Sub-Branch (Subordinate)</option>
            </select>
          </Field>
        </FormGrid>

        <Field
          label="Parent Branch"
          htmlFor={`edit-parent-${branch.id}`}
          hint="Self and descendant branches are excluded to prevent circular hierarchy."
        >
          <select
            id={`edit-parent-${branch.id}`}
            name="parentBranchId"
            className="select"
            value={parentBranchId}
            onChange={(e) => {
              const nextParent = e.target.value;
              setParentBranchId(nextParent);
              setHierarchyConfirmed(false);
              if (nextParent !== "none" && branchType === "MAIN") {
                setBranchType("SUB_BRANCH");
              }
            }}
          >
            <option value="none">None (Top Level)</option>
            {eligibleParents.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.code}) · {p.branchType}
              </option>
            ))}
          </select>
        </Field>

        {hierarchyChanged && (
          <div className="rounded-lg border border-amber-300/70 bg-amber-50/70 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <div className="space-y-1.5">
                <p className="font-semibold">Hierarchy Change Confirmation Required</p>
                <p className="text-[11px] opacity-90">
                  Changing branch type or parent campus updates inherited visibility for staff
                  assigned with <span className="font-mono">BRANCH_AND_DESCENDANTS</span> scope.
                </p>
                <label className="flex cursor-pointer items-center gap-2 pt-1 font-medium">
                  <input
                    type="checkbox"
                    checked={hierarchyConfirmed}
                    onChange={(e) => setHierarchyConfirmed(e.target.checked)}
                    className="size-3.5 accent-[var(--brand)]"
                  />
                  <span>I confirm this campus hierarchy update</span>
                </label>
              </div>
            </div>
          </div>
        )}

        <div className="flex items-center gap-2 pt-1">
          <button
            type="submit"
            disabled={pending || (hierarchyChanged && !hierarchyConfirmed)}
            className="btn btn-primary btn-sm"
          >
            {pending && <Loader2 className="size-3.5 animate-spin" />}
            {pending ? "Saving…" : hierarchyChanged ? "Confirm & Save Hierarchy" : "Save Branch"}
          </button>
          <button type="button" onClick={() => setOpen(false)} className="btn btn-ghost btn-sm">
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}
