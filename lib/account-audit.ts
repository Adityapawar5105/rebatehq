/** Restrict the join to the event workspace. The caller checks audit.read and users.read separately. */
export function accountAuditQuery(directory: boolean) {
  return `
   SELECT a.id,a.actor_id,a.action,a.entity_type,a.entity_id,a.created_at
     ${directory ? ",m.email AS actor_email" : ""}
   FROM audit_log a
   ${directory ? "LEFT JOIN membership m ON m.tenant_id=a.tenant_id AND m.user_id=a.actor_id" : ""}
   WHERE a.tenant_id=$1
     AND a.entity_type IN ('tenant','membership','invite','workspace_licence','licence_seat','licence_location','licence_device')
     AND a.action ~ '^(tenant|membership|invite|workspace_licence|licence_seat|licence_location|licence_device)\\.'
     AND ($2::text IS NULL OR a.actor_id::text=$2)
     AND ($3::text IS NULL OR strpos(lower(a.action),lower($3))>0)
     AND ($4::date IS NULL OR a.created_at >= ($4::date::timestamp AT TIME ZONE 'UTC'))
     AND ($5::date IS NULL OR a.created_at < (($5::date+1)::timestamp AT TIME ZONE 'UTC'))
   ORDER BY a.created_at DESC,a.id DESC LIMIT $6`;
}
