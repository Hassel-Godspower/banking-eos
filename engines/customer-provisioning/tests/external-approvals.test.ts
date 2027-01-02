import { describe, expect, it, vi } from "vitest";
import type { AuditContext, AuthorizationBoundary, ProvisioningAuditSink, ProvisioningPlan } from "../src/index.js";
import type { ProvisioningOperationStore } from "../src/orchestrator.js";
import type { ProvisioningPgQueryable } from "../src/postgres-store.js";
import { DurableExternalStepApprovalService, PostgresExternalStepApprovalStore } from "../src/external-approvals.js";

const actor:AuditContext={actorId:"approver-1",institutionId:"bank-tenant",correlationId:"corr-1",occurredAt:"2027-01-02T12:00:00.000Z"};
const plan:ProvisioningPlan={
 operationId:"operation-123",deploymentId:"deployment-1",institutionId:"bank-tenant",configRevision:1,
 plannedAt:actor.occurredAt,requiresApproval:true,
 steps:[
  {id:"establish-institution-boundary",idempotencyKey:"local-key",description:"local",dependsOn:[],requiresExternalChangeApproval:false,timeoutSeconds:30,retry:{maxAttempts:2,backoffSeconds:[1]}},
  {id:"configure-federated-identity",idempotencyKey:"idp-key",description:"idp",dependsOn:[],requiresExternalChangeApproval:true,timeoutSeconds:30,retry:{maxAttempts:2,backoffSeconds:[1]}},
  {id:"register-integration-endpoints",idempotencyKey:"integration-key",description:"integration",dependsOn:[],requiresExternalChangeApproval:true,timeoutSeconds:30,retry:{maxAttempts:2,backoffSeconds:[1]}},
 ],
};
function fixture(){
 const queries:string[]=[];
 const db={query:vi.fn(async(sql:string)=>{queries.push(sql);if(sql.includes("SELECT step_id"))return {rows:[{step_id:"configure-federated-identity"}],rowCount:1};if(sql.includes("SELECT EXISTS"))return {rows:[{approved:true}],rowCount:1};return {rows:[{approved_at:actor.occurredAt,approved_by:actor.actorId}],rowCount:1};})} as unknown as ProvisioningPgQueryable;
 const operations={getPlan:vi.fn(async()=>plan)} as unknown as ProvisioningOperationStore;
 const authorization={assertAllowed:vi.fn(async()=>{})} as unknown as AuthorizationBoundary;
 const audit={record:vi.fn(async()=>{})} as unknown as ProvisioningAuditSink;
 const store=new PostgresExternalStepApprovalStore(db);
 const service=new DurableExternalStepApprovalService(db,operations,authorization,audit,store);
 return {db,queries,operations,authorization,audit,store,service};
}
describe("durable external provisioning approvals",()=>{
 it("requires BE-004 approval authorization and persists only plan-declared external steps",async()=>{
  const f=fixture();
  const result=await f.service.approve(actor,"bank-tenant","operation-123",["configure-federated-identity"]);
  expect(result[0]).toMatchObject({stepId:"configure-federated-identity",status:"approved",approvedBy:"approver-1"});
  expect(f.authorization.assertAllowed).toHaveBeenCalledWith({actorId:"approver-1",institutionId:"bank-tenant",action:"institution.provisioning.external-step.approve",resourceId:"operation-123"});
  expect(f.authorization.assertAllowed).toHaveBeenCalledWith({actorId:"approver-1",institutionId:"bank-tenant",action:"institution.provisioning.external-step.approve",resourceId:"operation-123:configure-federated-identity"});
  expect(f.queries[0]).toContain("INSERT INTO customer_provisioning.provisioning_step_approvals");
  expect(f.audit.record).toHaveBeenCalledOnce();
 });
 it("rejects local or unknown step IDs before writing approval records",async()=>{
  const f=fixture();
  await expect(f.service.approve(actor,"bank-tenant","operation-123",["establish-institution-boundary"])).rejects.toThrow("outside the external-change plan");
  expect(f.db.query).not.toHaveBeenCalled();
 });
 it("rejects cross-institution approval attempts before authorization",async()=>{
  const f=fixture();
  await expect(f.service.approve(actor,"other-bank","operation-123",["configure-federated-identity"])).rejects.toThrow("matching institution scope");
  expect(f.authorization.assertAllowed).not.toHaveBeenCalled();
 });
 it("rejects duplicate approval IDs",async()=>{
  const f=fixture();
  await expect(f.service.approve(actor,"bank-tenant","operation-123",["configure-federated-identity","configure-federated-identity"])).rejects.toThrow("unique list");
  expect(f.db.query).not.toHaveBeenCalled();
 });
 it("revokes an existing approval with a separate BE-004 action",async()=>{
  const f=fixture();
  const result=await f.service.revoke(actor,"bank-tenant","operation-123",["configure-federated-identity"]);
  expect(result[0]).toMatchObject({status:"revoked",revokedBy:"approver-1"});
  expect(f.authorization.assertAllowed).toHaveBeenCalledWith({actorId:"approver-1",institutionId:"bank-tenant",action:"institution.provisioning.external-step.revoke",resourceId:"operation-123"});
  expect(f.authorization.assertAllowed).toHaveBeenCalledWith({actorId:"approver-1",institutionId:"bank-tenant",action:"institution.provisioning.external-step.revoke",resourceId:"operation-123:configure-federated-identity"});
  expect(f.queries[0]).toContain("UPDATE customer_provisioning.provisioning_step_approvals");
 });
 it("worker resolver reads only currently approved step IDs",async()=>{
  const f=fixture();
  const result=await f.store.getApprovedStepIds({institutionId:"bank-tenant",operationId:"operation-123"});
  expect(result).toEqual(new Set(["configure-federated-identity"]));
  expect(f.queries[0]).toContain("status='approved'");
  expect(await f.store.isStepApproved({institutionId:"bank-tenant",operationId:"operation-123",stepId:"configure-federated-identity"})).toBe(true);
 });
});
