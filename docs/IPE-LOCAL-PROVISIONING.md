# IPE Local Institutional Provisioning Pack

## Purpose and boundary

The local provisioning pack turns an approved institution setup revision into customer-owned institutional metadata. It does not process customer accounts, balances, deposits, withdrawals, payments or settlement. It does not create BE-004 identities or permission grants.

## Migration

Apply `0005_local_institution_provisioning.sql` using the customer installation migration runner. It creates:
- institution installation state;
- immutable applied setup snapshots with the approved digest and approver evidence;
- organisation units and reporting-parent references;
- descriptive role profiles and scopes;
- enabled-module configuration metadata;
- readiness evidence for the applied revision.

Every table has forced row-level security scoped by the transaction-local `app.institution_id` value. The worker must use `PostgresProvisioningDatabase.runInInstitutionScope` and a non-owner, non-superuser, non-BYPASSRLS database role.

The migration intentionally does not create a privileged runtime role or grant it privileges. A customer DBA must create the least-privilege role and grant only the required access after reviewing the deployment. For example, adapt this to the customer role name and their schema policy:

```sql
GRANT USAGE ON SCHEMA customer_provisioning TO banking_eos_runtime;
GRANT SELECT, INSERT, UPDATE ON
  customer_provisioning.institution_installations,
  customer_provisioning.institution_setup_snapshots,
  customer_provisioning.institution_org_units,
  customer_provisioning.institution_role_profiles,
  customer_provisioning.institution_enabled_modules,
  customer_provisioning.institution_readiness,
  customer_provisioning.institution_config_revisions,
  customer_provisioning.provisioning_operations,
  customer_provisioning.provisioning_steps,
  customer_provisioning.provisioning_audit_events
TO banking_eos_runtime;
```

The role must not own these tables, bypass RLS, create roles, alter schema objects, or access other institutions. Confirm any additional privileges required by the selected BE-004 and audit adapters. Do not copy this example blindly into production.

## Built-in handlers

The customer worker automatically registers the six local handlers:
- `establish-institution-boundary`
- `persist-configuration-revision`
- `provision-organisation-structure`
- `register-role-profiles`
- `enable-approved-modules`
- `complete-provisioning-readiness`

Each handler loads the approved configuration from the customer's ICR, validates institution and deployment IDs, recomputes its canonical SHA-256 digest, and writes only within the current institution scope. Writes are idempotent and revision-aware. The applied snapshot is immutable for a given institution/revision. Readiness verifies the installation row, snapshot digest and counts of active organisation units, role profiles and enabled modules.

The worker adapter now supplies only customer-specific BE-004 authorization, durable approval resolution, trusted worker context and any separately reviewed external handlers. Do not register a second handler for one of the six built-in step IDs.

## Role and module semantics

Role profiles contain a label and scope only. They do not contain grants, permission sets, policies or credentials. BE-004 remains the only authority for authorization. Enabled modules record configuration selection; they do not constitute a licence entitlement or grant access.

## External steps

Federated identity and integration registration are not included in the local handler set. They remain fail-closed unless the customer supplies an approved external-step resolver and exact reviewed handlers. No public provider API is called by this pack.

## Validation and remaining acceptance

CI validates TypeScript and unit behaviour and applies migrations to a disposable PostgreSQL database. Before customer production use, execute end-to-end tests with the actual non-owner runtime role, RLS enabled, multiple institution IDs, concurrent workers, rollback/retry, and the customer's BE-004 adapter. Verify database grants and audit retention against the institution's security policy.
