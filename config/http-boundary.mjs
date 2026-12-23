// Exhaustive route classification. A new API must be reviewed before the gate passes.
export const RETIRED_API_PATHS = Object.freeze([
  'connectors','customers','import-preview','imports','imports/preview','ingestion',
  'mapping-templates','policy','products','prototype-import','quotes',
  'quotes/[quoteId]/decision','quotes/[quoteId]/send','search','tenant/export',
]);
export const CONTROL_API_PATHS = Object.freeze([
  'audit','auth/login','auth/code','auth/logout','dev/impersonate','dev/impersonate/stop',
  'health','invites','tenant/delete','tenant/switch','tenants','users','users/[userId]',
  'licence','licence/seats','licence/locations','licence/devices','relay','bench',
  // Pre-pilot readiness phase 1 (8 Dec 2026): the public pilot request form. It emails support and stores nothing.
  'pilot-request','profile',
  // PR 4.2 (23 Dec 2026): a person's own encrypted vault copies; 404 unless VAULT_SYNC_ENABLED is on.
  'vault-sync/[action]',
  // Stress test plan F2 (15 Dec 2026): an Owner cancels a pending invitation (invite.revoked_at, audited).
  'invites/[inviteId]',
]);
export const RETIRED_PAGE_PATHS = Object.freeze([
  'dashboard','prices','quoting','rebates','account/data','account/policy',
  'legacy/dashboard','legacy/prices','legacy/quoting','legacy/rebates',
  'legacy/account/data','legacy/account/policy','legacy/account/audit',
]);
export const CONTROL_TABLES = Object.freeze([
  'tenant','membership','invite','audit_log','workspace_licence','licence_seat','licence_location','licence_device',
  // 7A: opaque ciphertext and public cryptographic/routing metadata only.
  'relay_device_key','relay_epoch','relay_key_wrap','relay_event','relay_pack_wrap','relay_pack_version',
  // PR 4.1: a person's own encrypted vault copies (sizes, order and hashes), the server's half of their key, and which
  // computer a sign-in was made on.
  'vault_sync_version','vault_sync_head','vault_sync_share','vault_sync_device','vault_sync_session',
  // 8D: the Owner's benchmark consent only; pseudonymous bands live in rebatehq_private behind SQL functions.
  'bench_consent',
]);
