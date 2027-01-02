import{describe,it,expect,vi}from"vitest";
import{PostgresSopRevisionSource,type SopRevisionPgClient,type SopRevisionPgHost}from"../src/postgres-sop-revision-source.js";
import type{SopDefinition}from"../src/sop-kpi.js";
const definition:SopDefinition={institutionId:"bank-01",sopId:"sop-01",revision:3,title:"Daily controls",departmentUnitId:"branch-01",applicableRoleProfileIds:["teller"],cadence:"daily",timeZone:"Africa/Lagos",steps:[{id:"step-01",title:"Count",instruction:"Count till",required:true,evidenceRequired:false}],effectiveFrom:"2027-01-01T00:00:00Z",authoredBy:"maker-01",approvedBy:"checker-01",approvedAt:"2027-01-01T01:00:00Z",status:"published"};
function setup(row:unknown){const query=vi.fn(async(sql:string,_params?:unknown[]):Promise<{rows:unknown[]}>=>(sql.includes("SELECT definition")?{rows:row?[row]:[]}:{rows:[]}));const client:SopRevisionPgClient={query:query as unknown as SopRevisionPgClient["query"]};const db:SopRevisionPgHost={query,transaction:async work=>work(client)};return{source:new PostgresSopRevisionSource(db),query}}
describe("PostgresSopRevisionSource",()=>{
 it("sets tenant RLS context and loads the exact published revision",async()=>{const x=setup({definition,status:"published"});expect(await x.source.getRevision({institutionId:"bank-01",sopId:"sop-01",revision:3})).toEqual(definition);expect(x.query.mock.calls[0][0]).toContain("set_config('app.institution_id',$1,true)")});
 it("returns null for a mismatched institution or revision",async()=>{const x=setup({definition:{...definition,institutionId:"bank-02"},status:"published"});expect(await x.source.getRevision({institutionId:"bank-01",sopId:"sop-01",revision:3})).toBeNull()});
 it("returns null when persisted JSON fails SOP validation",async()=>{const x=setup({definition:{...definition,steps:[]},status:"published"});expect(await x.source.getRevision({institutionId:"bank-01",sopId:"sop-01",revision:3})).toBeNull()});
 it("returns null when the relational status disagrees with the immutable definition",async()=>{const x=setup({definition,status:"retired"});expect(await x.source.getRevision({institutionId:"bank-01",sopId:"sop-01",revision:3})).toBeNull()});
});
