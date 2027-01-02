import { describe, expect, it, vi } from "vitest";
import { LocalInstitutionProvisioningHandlers } from "../src/local-provisioning.js";
import type { InstitutionConfigurationRegistry, ProvisioningPgQueryable } from "../src/postgres-store.js";
import type { InstitutionSetup } from "../src/institution-setup.js";
import type { ProvisioningPlan } from "../src/index.js";
import { computeContentDigest } from "../src/postgres-store.js";

const setup: InstitutionSetup = {
 schemaVersion:"1.0",deploymentId:"deploy-001",institutionId:"inst-001",legalName:"Example Bank Plc",displayName:"Example Bank",
 institutionType:"commercial-bank",jurisdiction:{countryCode:"NG",regulatoryRegions:["Nigeria"]},
 localisation:{locale:"en-NG",timeZone:"Africa/Lagos",currency:"NGN"},
 organisationUnits:[{id:"hq",name:"Head Office",kind:"head-office"},{id:"ops",name:"Operations",kind:"department",parentId:"hq"}],
 roleProfiles:[{id:"employee",name:"Employee",scope:"self"}],enabledModules:["organisation","workforce"],
 identity:{mode:"local-bootstrap"},integrations:[]
};
const plan: ProvisioningPlan={operationId:"operation-001",deploymentId:setup.deploymentId,institutionId:setup.institutionId,configRevision:1,plannedAt:"2027-01-02T00:00:00Z",requiresApproval:false,steps:[]};
function fixture() {
 const queries:string[]=[];
 const db={query:vi.fn(async (sql:string)=>{queries.push(sql);if(sql.includes("SELECT content_digest FROM customer_provisioning.institution_setup_snapshots"))return {rows:[{content_digest:computeContentDigest(setup)}],rowCount:1};if(sql.includes("SELECT installation_state,config_revision"))return {rows:[{installation_state:"configuring",config_revision:1}],rowCount:1};if(sql.includes("SELECT count(*)::text")){const n=sql.includes("institution_org_units")?2:sql.includes("institution_role_profiles")?1:2;return {rows:[{count:String(n)}],rowCount:1};}return {rows:[],rowCount:1};})} as unknown as ProvisioningPgQueryable;
 const configurations={getApproved:vi.fn(async()=>({content:setup,ref:{institutionId:setup.institutionId,revision:1,contentDigest:computeContentDigest(setup),schemaVersion:"1.0",approvedBy:"admin",approvedAt:"2027-01-02T00:00:00Z"}}))} as unknown as InstitutionConfigurationRegistry;
 return {queries,db,configurations};
}
describe("local institutional provisioning handlers",()=>{
 it("registers only the six local institution steps",()=>{const f=fixture();const ids=new LocalInstitutionProvisioningHandlers(f.db,f.configurations).handlers().map(x=>x.stepId);expect(ids).toEqual(["establish-institution-boundary","persist-configuration-revision","provision-organisation-structure","register-role-profiles","enable-approved-modules","complete-provisioning-readiness"]);expect(ids).not.toContain("configure-federated-identity");expect(ids).not.toContain("register-integration-endpoints");});
 it("checks the approved config digest before local writes",async()=>{const f=fixture();f.configurations.getApproved=vi.fn(async()=>({content:setup,ref:{institutionId:setup.institutionId,revision:1,contentDigest:"0".repeat(64),schemaVersion:"1.0",approvedBy:"admin",approvedAt:"2027-01-02T00:00:00Z"}})) as never;const handler=new LocalInstitutionProvisioningHandlers(f.db,f.configurations).handlers()[0];await expect(handler.execute({plan,step:plan.steps[0] as never,context:{actorId:"worker",institutionId:setup.institutionId,correlationId:"corr",occurredAt:"2027-01-02T00:00:00Z"},idempotencyKey:"x",signal:new AbortController().signal})).rejects.toThrow("CONFIGURATION_DIGEST_MISMATCH");expect(f.db.query).not.toHaveBeenCalled();});
 it("stores role profiles as descriptive metadata without granting permissions",async()=>{const f=fixture();const handler=new LocalInstitutionProvisioningHandlers(f.db,f.configurations).handlers()[3];await handler.execute({plan,step:plan.steps[0] as never,context:{actorId:"worker",institutionId:setup.institutionId,correlationId:"corr",occurredAt:"2027-01-02T00:00:00Z"},idempotencyKey:"x",signal:new AbortController().signal});expect(f.queries.some(q=>q.includes("institution_role_profiles"))).toBe(true);expect(f.queries.some(q=>/GRANT|permission|authorization/i.test(q))).toBe(false);});
 it("writes readiness only after verifying each configured record count",async()=>{const f=fixture();const handler=new LocalInstitutionProvisioningHandlers(f.db,f.configurations).handlers()[5];await handler.execute({plan,step:plan.steps[0] as never,context:{actorId:"worker",institutionId:setup.institutionId,correlationId:"corr",occurredAt:"2027-01-02T00:00:00Z"},idempotencyKey:"x",signal:new AbortController().signal});expect(f.queries.some(q=>q.includes("institution_readiness"))).toBe(true);});
});
