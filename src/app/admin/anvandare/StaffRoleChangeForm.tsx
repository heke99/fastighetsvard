"use client";

import { useActionState, useState } from "react";
import type { RoleOption } from "@/components/admin/RoleSelect";
import { ACTIONS, RESOURCES, hasPermission, propertyScopeForPermission } from "@/lib/permissions";
import { preserveControlledForm } from "@/lib/preserve-controlled-form";
import { permissionLabel } from "@/lib/settings-navigation";
import { reviewStaffRoleChangeAction, type StaffRoleReview, type StaffRoleReviewState } from "./staff-access-actions";

type Assignment = StaffRoleReview["before"][number];

function EffectiveAccess({ title, assignments, active }: { title: string; assignments: Assignment[]; active: boolean }) {
  const globalPermissions = assignments.filter(row => !row.propertyId).flatMap(row => row.permissions);
  const properties = [...new Map(assignments.filter(row => row.propertyId).map(row => [row.propertyId!, row.propertyName])).entries()];
  const context = {
    permissions: globalPermissions,
    propertyPermissions: properties.map(([propertyId]) => ({
      propertyId, permissions: assignments.filter(row => row.propertyId === propertyId).flatMap(row => row.permissions),
    })),
  };
  const permissions = RESOURCES.flatMap(resource => ACTIONS.map(action => ({ resource, action })));
  const orgWide = permissions.filter(({ resource, action }) => hasPermission(globalPermissions, resource, action));
  const orgRoles = assignments.filter(row => !row.propertyId).map(row => row.roleName);
  return <div className="space-y-2">
    <h4 className="font-semibold">{title}</h4>
    <p>Organisationsroll: {orgRoles.join(", ") || "Ingen"}</p>
    {!active && <p>Ingen aktiv åtkomst före aktivering.</p>}
    <details><summary>Behörigheter i hela organisationen ({orgWide.length})</summary>
      {orgWide.length ? <ul className="list-disc pl-5">{orgWide.map(({ resource, action }) => <li key={`${resource}:${action}`}>{permissionLabel(`${resource}:${action}`)}</li>)}</ul> : <p>Inga organisationsbehörigheter.</p>}
    </details>
    {properties.map(([propertyId, propertyName]) => {
      const roles = assignments.filter(row => row.propertyId === propertyId).map(row => row.roleName);
      const additional = permissions.filter(({ resource, action }) => propertyScopeForPermission(context, resource, action)?.includes(propertyId));
      return <details key={propertyId}><summary>{propertyName}: {roles.join(", ")}</summary>
        {additional.length ? <ul className="list-disc pl-5">{additional.map(({ resource, action }) => <li key={`${resource}:${action}`}>{permissionLabel(`${resource}:${action}`)}</li>)}</ul> : <p>Inga ytterligare behörigheter utöver organisationsrollen.</p>}
      </details>;
    })}
  </div>;
}

export function StaffRoleChangeForm({ userId, roles, defaultRole, propertyRoles }: {
  userId: string;
  roles: RoleOption[];
  defaultRole: string;
  propertyRoles: { id: string; roleName: string; propertyName: string }[];
}) {
  const [role, setRole] = useState(defaultRole);
  const [removeIds, setRemoveIds] = useState<string[]>([]);
  const [state, action, pending] = useActionState(reviewStaffRoleChangeAction, { status: "idle" } as StaffRoleReviewState);
  const review = state.status === "review" && state.roleId === role
    && state.removeIds.join() === [...removeIds].sort().join() ? state.review : null;
  return <form ref={preserveControlledForm} action={action} aria-busy={pending} className="space-y-3">
    <input type="hidden" name="userId" value={userId} />
    <input type="hidden" name="version" value={review?.version ?? ""} />
    {state.status === "error" && <p role="alert" className="text-sm text-red-800">{state.message}</p>}
    {state.status === "success" && <p role="status">{state.message}</p>}
    <fieldset disabled={pending} className="space-y-3">
      <label className="block"><span className="label">Ny organisationsroll</span>
        <select name="roleId" value={role} onChange={event => setRole(event.target.value)} required className="input">
          <option value="" disabled>Välj roll</option>
          {roles.map(option => <option value={option.id} key={option.id}>{option.name}</option>)}
        </select>
      </label>
      {propertyRoles.length > 0 && <fieldset className="space-y-1">
        <legend className="label">Fastighetsroller</legend>
        <p className="text-sm">Fastighetsrollerna behålls om du inte markerar dem för borttagning.</p>
        {propertyRoles.map(assignment => <label key={assignment.id} className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" name="removePropertyAssignment" value={assignment.id} checked={removeIds.includes(assignment.id)}
            onChange={event => setRemoveIds(ids => event.target.checked ? [...ids, assignment.id] : ids.filter(id => id !== assignment.id))} />
          Ta bort {assignment.roleName} för {assignment.propertyName}
        </label>)}
      </fieldset>}
      <button name="intent" value="review" type="submit" className="btn-secondary">Granska rollbytet</button>
      {review && <div className="space-y-3 rounded-lg border border-stone-200 p-3">
        <div className="grid gap-4 text-sm sm:grid-cols-2">
          <EffectiveAccess title="Åtkomst före" assignments={review.before} active={review.active} />
          <EffectiveAccess title="Åtkomst efter" assignments={review.after} active={review.active} />
        </div>
        <button type="submit" name="intent" value="confirm" className="btn-primary">Bekräfta rollbyte</button>
      </div>}
    </fieldset>
  </form>;
}
