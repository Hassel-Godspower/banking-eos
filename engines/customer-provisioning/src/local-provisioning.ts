import type { AuditContext, ProvisioningPlan } from "./index.js";
import type { ProvisioningPgQueryable, InstitutionConfigurationRegistry } from "./postgres-store.js";
import { computeContentDigest } from "./postgres-store.js";
import { validateInstitutionSetup, type InstitutionSetup } from "./institution-setup.js";
import type { ProvisioningStepHandler } from "./provisioning-execution.js";

function asSetup(value: unknown, plan: ProvisioningPlan): InstitutionSetup {
  const validation = validateInstitutionSetup(value);
  if (!validation.valid) throw new Error("Approved institution configuration is invalid.");
  const setup = value as InstitutionSetup;
  if (setup.institutionId !== plan.institutionId || setup.deploymentId !== plan.deploymentId) {
    throw new Error("Approved configuration does not match the provisioning plan scope.");
  }
  return setup;
}

/**
 * Built-in local database handlers. They only create institution metadata and
 * never grant permissions or contact identity providers, Cloudflare or banking systems.
 * Run these through PostgresProvisioningDatabase.runInInstitutionScope.
 */
export class LocalInstitutionProvisioningHandlers {
  constructor(
    private readonly db: ProvisioningPgQueryable,
    private readonly configurations: InstitutionConfigurationRegistry,
  ) {}

  private async approved(plan: ProvisioningPlan): Promise<{ setup: InstitutionSetup; ref: { contentDigest: string; schemaVersion: string; approvedBy: string; approvedAt: string } }> {
    const stored = await this.configurations.getApproved(plan.institutionId, plan.configRevision);
    if (!stored) throw new Error("APPROVED_CONFIGURATION_NOT_FOUND");
    if (computeContentDigest(stored.content) !== stored.ref.contentDigest) throw new Error("CONFIGURATION_DIGEST_MISMATCH");
    return { setup: asSetup(stored.content, plan), ref: stored.ref };
  }

  handlers(): ProvisioningStepHandler[] {
    return [
      { stepId: "establish-institution-boundary", execute: input => this.establish(input.plan) },
      { stepId: "persist-configuration-revision", execute: input => this.persist(input.plan) },
      { stepId: "provision-organisation-structure", execute: input => this.organisation(input.plan) },
      { stepId: "register-role-profiles", execute: input => this.roles(input.plan) },
      { stepId: "enable-approved-modules", execute: input => this.modules(input.plan) },
      { stepId: "complete-provisioning-readiness", execute: input => this.readiness(input.plan) },
    ];
  }

  private async establish(plan: ProvisioningPlan) {
    const { setup } = await this.approved(plan);
    await this.db.query(
      `INSERT INTO customer_provisioning.institution_installations
       (institution_id,deployment_id,legal_name,display_name,institution_type,country_code,config_revision,installation_state)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'configuring')
       ON CONFLICT (institution_id) DO UPDATE SET
         deployment_id=EXCLUDED.deployment_id,legal_name=EXCLUDED.legal_name,display_name=EXCLUDED.display_name,
         institution_type=EXCLUDED.institution_type,country_code=EXCLUDED.country_code,
         config_revision=EXCLUDED.config_revision,installation_state='configuring',updated_at=now()
       WHERE customer_provisioning.institution_installations.config_revision <= EXCLUDED.config_revision`,
      [setup.institutionId,setup.deploymentId,setup.legalName,setup.displayName,setup.institutionType,setup.jurisdiction.countryCode,plan.configRevision],
    );
    const check = await this.db.query<{deployment_id:string;config_revision:number}>(
      "SELECT deployment_id,config_revision FROM customer_provisioning.institution_installations WHERE institution_id=$1",
      [plan.institutionId],
    );
    if (!check.rows[0] || check.rows[0].deployment_id !== plan.deploymentId || Number(check.rows[0].config_revision) < plan.configRevision) {
      throw new Error("INSTITUTION_BOUNDARY_CONFLICT");
    }
    return { outputDigest: computeContentDigest({institutionId:plan.institutionId,deploymentId:plan.deploymentId,revision:plan.configRevision}) };
  }

  private async persist(plan: ProvisioningPlan) {
    const { setup, ref } = await this.approved(plan);
    await this.db.query(
      `INSERT INTO customer_provisioning.institution_setup_snapshots
       (institution_id,config_revision,schema_version,content,content_digest,approved_by,approved_at)
       VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7)
       ON CONFLICT (institution_id,config_revision) DO NOTHING`,
      [plan.institutionId,plan.configRevision,ref.schemaVersion,JSON.stringify(setup),ref.contentDigest,ref.approvedBy,ref.approvedAt],
    );
    const result = await this.db.query<{content_digest:string}>(
      "SELECT content_digest FROM customer_provisioning.institution_setup_snapshots WHERE institution_id=$1 AND config_revision=$2",
      [plan.institutionId,plan.configRevision],
    );
    if (!result.rows[0] || result.rows[0].content_digest !== ref.contentDigest) throw new Error("IMMUTABLE_CONFIGURATION_REVISION_CONFLICT");
    return { outputDigest: ref.contentDigest };
  }

  private async organisation(plan: ProvisioningPlan) {
    const { setup } = await this.approved(plan);
    const ids = setup.organisationUnits.map(x=>x.id);
    for (const unit of setup.organisationUnits) {
      await this.db.query(
        `INSERT INTO customer_provisioning.institution_org_units
         (institution_id,unit_id,config_revision,name,unit_kind,parent_unit_id,active)
         VALUES ($1,$2,$3,$4,$5,$6,true)
         ON CONFLICT (institution_id,unit_id) DO UPDATE SET
           config_revision=EXCLUDED.config_revision,name=EXCLUDED.name,unit_kind=EXCLUDED.unit_kind,
           parent_unit_id=EXCLUDED.parent_unit_id,active=true,updated_at=now()
         WHERE customer_provisioning.institution_org_units.config_revision <= EXCLUDED.config_revision`,
        [plan.institutionId,unit.id,plan.configRevision,unit.name,unit.kind,unit.parentId ?? null],
      );
    }
    await this.db.query(
      `UPDATE customer_provisioning.institution_org_units SET active=false,config_revision=$2,updated_at=now()
       WHERE institution_id=$1 AND NOT (unit_id = ANY($3::text[])) AND config_revision <= $2`,
      [plan.institutionId,plan.configRevision,ids],
    );
    return { outputDigest: computeContentDigest(setup.organisationUnits) };
  }

  private async roles(plan: ProvisioningPlan) {
    const { setup } = await this.approved(plan);
    const ids = setup.roleProfiles.map(x=>x.id);
    for (const role of setup.roleProfiles) {
      await this.db.query(
        `INSERT INTO customer_provisioning.institution_role_profiles
         (institution_id,role_profile_id,config_revision,name,scope,active)
         VALUES ($1,$2,$3,$4,$5,true)
         ON CONFLICT (institution_id,role_profile_id) DO UPDATE SET
           config_revision=EXCLUDED.config_revision,name=EXCLUDED.name,scope=EXCLUDED.scope,active=true,updated_at=now()
         WHERE customer_provisioning.institution_role_profiles.config_revision <= EXCLUDED.config_revision`,
        [plan.institutionId,role.id,plan.configRevision,role.name,role.scope],
      );
    }
    await this.db.query(
      `UPDATE customer_provisioning.institution_role_profiles SET active=false,config_revision=$2,updated_at=now()
       WHERE institution_id=$1 AND NOT (role_profile_id = ANY($3::text[])) AND config_revision <= $2`,
      [plan.institutionId,plan.configRevision,ids],
    );
    // Deliberately no permission, policy or grant columns are written here.
    return { outputDigest: computeContentDigest(setup.roleProfiles) };
  }

  private async modules(plan: ProvisioningPlan) {
    const { setup } = await this.approved(plan);
    const ids = setup.enabledModules;
    await this.db.query(
      `UPDATE customer_provisioning.institution_enabled_modules SET enabled=false,config_revision=$2,updated_at=now()
       WHERE institution_id=$1 AND config_revision <= $2`,
      [plan.institutionId,plan.configRevision],
    );
    for (const moduleId of ids) {
      await this.db.query(
        `INSERT INTO customer_provisioning.institution_enabled_modules
         (institution_id,module_id,config_revision,enabled)
         VALUES ($1,$2,$3,true)
         ON CONFLICT (institution_id,module_id) DO UPDATE SET
           config_revision=EXCLUDED.config_revision,enabled=true,updated_at=now()
         WHERE customer_provisioning.institution_enabled_modules.config_revision <= EXCLUDED.config_revision`,
        [plan.institutionId,moduleId,plan.configRevision],
      );
    }
    return { outputDigest: computeContentDigest(ids) };
  }

  private async readiness(plan: ProvisioningPlan) {
    const { setup, ref } = await this.approved(plan);
    const [installation, snapshot, units, roles, modules] = await Promise.all([
      this.db.query<{installation_state:string;config_revision:number}>("SELECT installation_state,config_revision FROM customer_provisioning.institution_installations WHERE institution_id=$1",[plan.institutionId]),
      this.db.query<{content_digest:string}>("SELECT content_digest FROM customer_provisioning.institution_setup_snapshots WHERE institution_id=$1 AND config_revision=$2",[plan.institutionId,plan.configRevision]),
      this.db.query<{count:string}>("SELECT count(*)::text AS count FROM customer_provisioning.institution_org_units WHERE institution_id=$1 AND config_revision=$2 AND active=true",[plan.institutionId,plan.configRevision]),
      this.db.query<{count:string}>("SELECT count(*)::text AS count FROM customer_provisioning.institution_role_profiles WHERE institution_id=$1 AND config_revision=$2 AND active=true",[plan.institutionId,plan.configRevision]),
      this.db.query<{count:string}>("SELECT count(*)::text AS count FROM customer_provisioning.institution_enabled_modules WHERE institution_id=$1 AND config_revision=$2 AND enabled=true",[plan.institutionId,plan.configRevision]),
    ]);
    const ready = ["configuring","ready"].includes(installation.rows[0]?.installation_state ?? "") &&
      Number(installation.rows[0]?.config_revision) === plan.configRevision &&
      snapshot.rows[0]?.content_digest === ref.contentDigest &&
      Number(units.rows[0]?.count) === setup.organisationUnits.length &&
      Number(roles.rows[0]?.count) === setup.roleProfiles.length &&
      Number(modules.rows[0]?.count) === setup.enabledModules.length;
    if (!ready) throw new Error("INSTITUTION_READINESS_CHECK_FAILED");
    const evidence = {configRevision:plan.configRevision,organisationUnits:setup.organisationUnits.length,roleProfiles:setup.roleProfiles.length,enabledModules:setup.enabledModules.length,configurationDigest:ref.contentDigest};
    await this.db.query(
      `INSERT INTO customer_provisioning.institution_readiness
       (institution_id,config_revision,operation_id,state,evidence)
       VALUES ($1,$2,$3,'ready',$4::jsonb)
       ON CONFLICT (institution_id,config_revision) DO UPDATE SET
         operation_id=EXCLUDED.operation_id,state='ready',verified_at=now(),evidence=EXCLUDED.evidence`,
      [plan.institutionId,plan.configRevision,plan.operationId,JSON.stringify(evidence)],
    );
    await this.db.query(
      "UPDATE customer_provisioning.institution_installations SET installation_state='ready',updated_at=now() WHERE institution_id=$1 AND config_revision=$2",
      [plan.institutionId,plan.configRevision],
    );
    return { outputDigest: computeContentDigest(evidence) };
  }
}
