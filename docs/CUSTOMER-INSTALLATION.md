# Banking EOS — Customer-Owned Installation Guide

## Deployment boundary

This deployment model places the Banking EOS installer service and its PostgreSQL database inside infrastructure controlled by the institution. The customer controls the cloud/on-premises account, network, DNS, TLS certificates, database, backups, secrets, identity provider, generated application artifacts and release approvals.

HighValue supplies the source code and reusable installer components. This workflow does not send institution configuration or database records to HighValue or Vercel.

## Requirements

- Linux host or customer-managed container platform.
- Node.js 22 and pnpm 9.15.4 for direct installation, or Docker Engine + Docker Compose.
- PostgreSQL 14 or newer, reachable only from the customer's private network.
- A reviewed BE-004 adapter module that exports `createInstallerAdapters({ pool })`.
- A customer-controlled TLS reverse proxy or private access gateway for remote administrator access.

Air-gapped deployments should mirror the approved container base image and npm packages into the institution's offline artifact repository before installation. Do not relax TLS, authentication or source verification to make an offline deployment work.

## 1. Install the database schema

Create a dedicated migration identity with the permissions required to create schemas, tables, indexes, constraints and migration ledger records. Supply `DATABASE_URL` through the customer's secret manager or protected deployment environment; do not commit it to source control or paste it into deployment logs.

From the repository root:

```sh
pnpm install
pnpm install:customer
```

The installer:
- Requires PostgreSQL 14+.
- Applies all BE-001 Institutional Core migrations before customer-provisioning migrations.
- Uses a PostgreSQL advisory lock to prevent concurrent installation runs.
- Records a SHA-256 checksum per migration scope and refuses to silently reapply changed migration files.
- Requires verified TLS for non-loopback database hosts. `PGSSLMODE=disable` is accepted only for loopback development.

Back up the customer database before upgrades. Never edit a migration that has already been applied; add a new, higher-numbered migration instead.

## 2. Create a least-privilege runtime role

The runtime service must not connect as the database owner or migration identity. A DBA can create a dedicated login role and set its password interactively or through the institution's credential manager:

```sql
CREATE ROLE banking_eos_runtime LOGIN;
GRANT CONNECT ON DATABASE <customer_database> TO banking_eos_runtime;
GRANT USAGE ON SCHEMA customer_provisioning TO banking_eos_runtime;

GRANT SELECT, INSERT, UPDATE
  ON customer_provisioning.institution_config_revisions
  TO banking_eos_runtime;
GRANT SELECT, INSERT, UPDATE
  ON customer_provisioning.provisioning_operations
  TO banking_eos_runtime;
GRANT SELECT, INSERT, UPDATE
  ON customer_provisioning.provisioning_steps
  TO banking_eos_runtime;
GRANT INSERT
  ON customer_provisioning.provisioning_audit_events
  TO banking_eos_runtime;
GRANT INSERT
  ON customer_provisioning.installer_audit_events
  TO banking_eos_runtime;

GRANT SELECT, INSERT, UPDATE
  ON customer_provisioning.provisioning_step_approvals,
     customer_provisioning.institution_installations,
     customer_provisioning.institution_setup_snapshots,
     customer_provisioning.institution_org_units,
     customer_provisioning.institution_role_profiles,
     customer_provisioning.institution_enabled_modules,
     customer_provisioning.institution_readiness
  TO banking_eos_runtime;

GRANT USAGE, SELECT ON SEQUENCE
  customer_provisioning.provisioning_audit_events_event_id_seq
  TO banking_eos_runtime;
GRANT USAGE, SELECT ON SEQUENCE
  customer_provisioning.installer_audit_events_event_id_seq
  TO banking_eos_runtime;
```

Do not grant DELETE, TRUNCATE, schema ownership, DDL or migration-ledger privileges to the runtime role. Migration 0003 enables and forces row-level security on the provisioning tables; API transactions set the institution scope from verified BE-004 context. The runtime role must not own these tables and must not have BYPASSRLS. Grant access to BE-001 tables separately if other Banking EOS services need them. Use a separate auditor role for audit-event review.

## 3. Supply the BE-004 adapter

The runtime deliberately contains no fallback login, shared administrator password, static bearer token or header-trusting identity implementation.

The customer supplies a reviewed module that exports:

```ts
export async function createInstallerAdapters({ pool }) {
  return {
    authenticator: {
      async authenticate(request) {
        // Verify the Authorization: Bearer credential with BE-004.
        // Return actorId, institutionId, correlationId and occurredAt
        // only from verified BE-004 claims; return null when invalid.
      }
    },
    authorization: {
      async assertAllowed({ actorId, institutionId, action, resourceId }) {
        // Delegate to BE-004's authoritative permission/policy decision.
        // Throw on denial. Never infer permission from a role label.
      }
    }
  };
}
```

The HTTP host requires a Bearer token and invokes the authenticator for each API request. The application service separately calls the authorization boundary for each action. The institution ID in the URL must match the authenticated institution context. Each request runs in a transaction with a transaction-local institution scope; PostgreSQL row-level security policies and composite foreign keys enforce that scope for configuration, operations, steps and audit events. The scope is reset automatically when the connection returns to the pool. The console does not persist the short-lived token in local or session storage.

The adapter is customer code and must be reviewed, tested and deployed by the institution. Do not expose the service until this adapter is connected and verified.

The installer supplies the durable external-step approval store itself; the adapter does not implement an approval resolver. BE-004 must authorize these actions: `institution.provisioning.external-step.approve`, `institution.provisioning.external-step.revoke`, and `institution.provisioning.approval.read`. For approve/revoke requests the service checks both the operation-level resource ID and each exact step using `resourceId: operationId + ":" + stepId`, so BE-004 can apply step-specific policies. The authenticated approval endpoints accept only step IDs marked as external-change steps in the stored provisioning plan. Approval and revocation evidence is persisted in `provisioning_step_approvals`. The customer worker rechecks the approval immediately before claiming each external step, and PostgreSQL verifies the active approval in the same atomic claim update. Revocation therefore blocks work that has not been claimed. It cannot roll back a provider action already in flight or completed. An approval cannot authorize a local step or a step belonging to another operation or institution.

## 4. Run directly on the customer host

Set the following environment variables through the customer's secret manager or service manager:

- `DATABASE_URL`: runtime-role connection to the customer's database.
- `BANKING_EOS_DATABASE_ROLE`: exact pre-created non-owner, non-BYPASSRLS runtime role to set transaction-locally.
- `BANKING_EOS_BE004_ADAPTER`: absolute path to the reviewed adapter module.
- `BANKING_EOS_HOST`: omit to bind to loopback (default `127.0.0.1`).
- `PORT`: optional; defaults to `8787`.
- `PGSSLROOTCERT`: optional customer CA file for verified database TLS.
- `PGSSLMODE`: use verified TLS for remote databases; disable only for loopback development.

Then run:

```sh
pnpm start:customer
```

## 5. Run with Docker Compose

The repository includes `engines/customer-provisioning/Dockerfile` and `docker-compose.customer.yml`. Supply these environment values through the customer's protected deployment environment. Set `DATABASE_URL` to the least-privilege runtime connection, and set `DATABASE_MIGRATION_URL` in the operator shell/secret manager to the separate migration identity:

- `DATABASE_URL`
- `BANKING_EOS_DATABASE_ROLE`: pre-created least-privilege PostgreSQL role.
- `BANKING_EOS_ADAPTER_FILE`: host path to the reviewed BE-004 adapter.
- `BANKING_EOS_DB_CA_FILE`: host path to the customer's database CA certificate.

Build the image and apply migrations as a one-off job:

```sh
docker compose -f docker-compose.customer.yml build
docker compose -f docker-compose.customer.yml run --rm -e DATABASE_URL="$DATABASE_MIGRATION_URL" banking-eos-installer pnpm --dir engines/customer-provisioning install:customer
docker compose -f docker-compose.customer.yml up -d
```

The container runs as the unprivileged Node user, drops Linux capabilities, uses a read-only root filesystem and publishes only to host loopback. The service binds inside the container for the loopback-published port; do not change the published host address to `0.0.0.0`. Place the institution's TLS reverse proxy/private gateway in front of the loopback endpoint. Do not expose port 8787 directly to the public internet.

## 6. Configure the institution

Open the customer-hosted URL at `https://<customer-hostname>/installer` through the institution's private gateway.

1. Enter the institution ID supplied by the customer's identity/governance bootstrap and a short-lived BE-004 bearer token.
2. Enter legal/display identity, type, jurisdiction and localisation.
3. Define organisation units and parent-child hierarchy, role profiles and approved modules.
4. Save the configuration draft. The API validates the payload and stores an immutable revision in the customer database.
5. If you return later or refresh the console, enter the same revision number and choose **Load saved draft**. The server authorizes the read through BE-004, revalidates the stored content and verifies its canonical content digest before returning it. This also restores the approved state if the revision has already been approved, so you can continue to plan preparation.
6. Review the revision and approve it using an actor authorized by BE-004. The server re-reads the persisted draft, revalidates it and verifies its canonical content digest before approval.
7. Prepare the provisioning plan from the approved revision. Copy the returned operation ID into your institution's change record.
8. For plans containing external changes, review the exact external step IDs and approve only those covered by the institution's change approval. The worker refuses external steps without a current approval; approvals can be revoked through the separate BE-004 action.
9. To resume status review after a browser refresh, paste the saved operation ID into the Operation ID field and choose **Refresh operation status**.

Role profiles in this form are descriptive scope profiles, not permission grants. BE-004 remains authoritative for identity and authorization. Never enter passwords, database URLs, API keys, customer account records or other secrets in the configuration form.

## API surface

- `POST /api/installer/v1/institutions/{institutionId}/configuration/drafts`
- `GET /api/installer/v1/institutions/{institutionId}/configuration/{revision}` — read and restore a saved draft (BE-004 authorization required).
- `POST /api/installer/v1/institutions/{institutionId}/configuration/{revision}/approve`
- `POST /api/installer/v1/institutions/{institutionId}/provisioning/operations`
- `GET /api/installer/v1/institutions/{institutionId}/provisioning/operations/{operationId}`
- `GET /healthz`

The health endpoint reports service liveness only; it is not an authenticated operational readiness check.

## Data ownership and security controls

- Configuration revisions, provisioning operations and installer audit events are stored in the customer's PostgreSQL database.
- Database credentials are supplied at runtime and are not included in manifests, browser bundles or generated applications.
- The API uses same-origin console requests, requires Bearer authentication, sets no-store/security headers, rejects non-JSON writes, limits request body size and rate-limits per actor/institution.
- The HTTP server binds to loopback by default. Remote access requires customer-managed TLS and a private gateway.
- Customer administrators control database backups, retention, key rotation, network rules, access logs and disaster recovery.
- The runtime does not call HighValue-hosted services, Vercel, Cloudflare or external banking systems.

## What this release does not do yet

This workflow installs the customer database schema and provides an authenticated institution configuration, approval, plan-preparation and status console. A customer-managed worker entrypoint and execution foundation are now included, with per-step leases, timeout handling, exact handler allowlisting and recovery. The worker still requires the institution's reviewed BE-004 worker adapter, durable external-step approval resolver and provider-specific handlers. Production identity-provider provisioning, core-banking integration registration, employee application generation, temporal links, signed artifacts and customer-environment end-to-end security acceptance are not yet complete.

Do not treat a successfully prepared plan as a completed installation. The institution's deployment is ready only after each required provider step has been implemented, approved, executed and independently verified.
