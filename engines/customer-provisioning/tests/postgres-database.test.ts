import { describe, expect, it, vi } from "vitest";
import { PostgresProvisioningDatabase, type ProvisioningPgClient, type ProvisioningPgPool } from "../src/postgres-database.js";

describe("worker institution scope",()=>{
 it("commits each statement in a short transaction with a fresh RLS scope",async()=>{
  const statements:string[]=[];
  const client={
   query:vi.fn(async(sql:string)=>{statements.push(sql);return {rows:[],rowCount:1};}),
   release:vi.fn()
  } as unknown as ProvisioningPgClient;
  const pool={
   query:vi.fn(async()=>({rows:[],rowCount:1})),
   connect:vi.fn(async()=>client)
  } as unknown as ProvisioningPgPool;
  const db=new PostgresProvisioningDatabase(pool,{databaseRole:"be_runtime"});
  await db.runInInstitutionScopePerQuery("inst-A",async()=>{
   await db.query("UPDATE one SET value=1");
   await db.query("UPDATE two SET value=2");
  });
  expect(pool.connect).toHaveBeenCalledTimes(2);
  expect(statements.filter(x=>x==="BEGIN")).toHaveLength(2);
  expect(statements.filter(x=>x==='SET LOCAL ROLE "be_runtime"')).toHaveLength(2);
  expect(statements.filter(x=>x.includes("set_config('app.institution_id'"))).toHaveLength(2);
  expect(statements.filter(x=>x==="COMMIT")).toHaveLength(2);
  expect(client.release).toHaveBeenCalledTimes(2);
 });
 it("rolls back a failed statement and releases its connection",async()=>{
  const statements:string[]=[];
  const client={
   query:vi.fn(async(sql:string)=>{statements.push(sql);if(sql==="UPDATE broken")throw new Error("failed");return {rows:[],rowCount:1};}),
   release:vi.fn()
  } as unknown as ProvisioningPgClient;
  const pool={query:vi.fn(),connect:vi.fn(async()=>client)} as unknown as ProvisioningPgPool;
  const db=new PostgresProvisioningDatabase(pool);
  await expect(db.runInInstitutionScopePerQuery("inst-A",()=>db.query("UPDATE broken"))).rejects.toThrow("failed");
  expect(statements).toContain("ROLLBACK");
  expect(client.release).toHaveBeenCalledOnce();
 });
});
