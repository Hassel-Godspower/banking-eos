import {validateSopDefinition,type SopDefinition} from "./sop-kpi.js";
export interface SopRevisionPgClient{query<T=Record<string,unknown>>(sql:string,params?:unknown[]):Promise<{rows:T[]}>}
export interface SopRevisionPgHost extends SopRevisionPgClient{transaction<T>(work:(client:SopRevisionPgClient)=>Promise<T>):Promise<T>}
type Row={definition:SopDefinition|string;status:string};
/** Reads the exact immutable SOP revision from the institution's own RLS-protected database. */
export class PostgresSopRevisionSource{
 constructor(private db:SopRevisionPgHost){}
 async getRevision(i:{institutionId:string;sopId:string;revision:number}):Promise<SopDefinition|null>{
  return this.db.transaction(async c=>{
   await c.query("SELECT set_config('app.institution_id',$1,true)",[i.institutionId]);
   const result=await c.query<Row>("SELECT definition,status FROM workforce_governance.sop_definitions WHERE institution_id=$1 AND sop_id=$2 AND revision=$3",[i.institutionId,i.sopId,i.revision]);
   const row=result.rows[0];if(!row)return null;
   const definition=typeof row.definition==="string"?JSON.parse(row.definition) as SopDefinition:row.definition;
   if(!definition||definition.institutionId!==i.institutionId||definition.sopId!==i.sopId||definition.revision!==i.revision||definition.status!==row.status||validateSopDefinition(definition).length)return null;
   return definition;
  });
 }
}
