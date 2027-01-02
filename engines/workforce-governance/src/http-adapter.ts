import {randomUUID} from "node:crypto";
import type {EvidenceReference,WorkforcePrincipal} from "./task-lifecycle.js";
import {WorkforceTaskCommandService} from "./task-lifecycle.js";

/** Host application must validate its real session/cookie/token and return a trusted BE-004 identity context. */
export interface WorkforceSessionResolver{
 resolvePrincipal(input:{session:unknown}):Promise<WorkforcePrincipal|null>;
}
export interface WorkforceHttpRequest{method:string;path:string;session:unknown;body?:unknown}
export interface WorkforceHttpResponse{status:number;body:Record<string,unknown>}
export interface WorkforceHttpOptions{
 sessions:WorkforceSessionResolver;
 commands:WorkforceTaskCommandService;
 now?:()=>string;
 correlationId?:()=>string;
}
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const errorMessage=(e:unknown)=>e instanceof Error?e.message:"";
function mapError(e:unknown):WorkforceHttpResponse{
 const m=errorMessage(e);
 if(m.includes("authorization denied")||m.includes("Only the assigned employee")||m.includes("Only the currently authorized assigned supervisor"))return{status:403,body:{error:"forbidden"}};
 if(m==="Task not found.")return{status:404,body:{error:"not_found"}};
 if(m.includes("conflict"))return{status:409,body:{error:"conflict"}};
 if(/required|invalid|Only |must |cannot |not submittable|not be reviewed|unavailable|evidence policy|reason|SOP steps|unknown SOP/i.test(m))return{status:400,body:{error:"invalid_request",message:m}};
 return{status:500,body:{error:"internal_error"}};
}
export function createWorkforceTaskHttpHandler(options:WorkforceHttpOptions){
 const now=options.now??(()=>new Date().toISOString());
 const correlationId=options.correlationId??(()=> "wf_"+randomUUID().replace(/-/g,""));
 return async(request:WorkforceHttpRequest):Promise<WorkforceHttpResponse>=>{
  try{
   const principal=await options.sessions.resolvePrincipal({session:request.session});
   if(!principal)return{status:401,body:{error:"unauthenticated"}};
   const path=request.path.split("?")[0];
   if(request.method==="GET"&&path==="/api/workforce/my-tasks")return{status:200,body:{tasks:await options.commands.listMyTasks(principal)}};
   if(request.method==="GET"&&path==="/api/workforce/review-queue")return{status:200,body:{tasks:await options.commands.listReviewQueue(principal)}};
   const match=/^\/api\/workforce\/tasks\/([A-Za-z0-9][A-Za-z0-9._:-]{1,127})(?:\/(submit|review))?$/.exec(path);
   if(!match)return{status:404,body:{error:"not_found"}};
   const taskId=match[1],action=match[2];
   if(request.method==="GET"&&!action){
    const task=await options.commands.readAssignedTask(principal,taskId);
    return{status:200,body:{task}};
   }
   if(request.method==="POST"&&action==="submit"){
    if(!object(request.body))return{status:400,body:{error:"invalid_request"}};
    const completedStepIds=request.body.completedStepIds;
    const evidence=request.body.evidence;
    if(!Array.isArray(completedStepIds)||!completedStepIds.every(x=>typeof x==="string")||!Array.isArray(evidence)||!evidence.every(isEvidence))return{status:400,body:{error:"invalid_request"}};
    const result=await options.commands.submit({principal,taskId,completedStepIds:completedStepIds as string[],evidence:evidence as EvidenceReference[],note:typeof request.body.note==="string"?request.body.note:undefined,submittedAt:now(),correlationId:correlationId()});
    return result==="conflict"?{status:409,body:{error:"conflict"}}:{status:200,body:{status:"submitted"}};
   }
   if(request.method==="POST"&&action==="review"){
    if(!object(request.body)||(request.body.decision!=="confirm"&&request.body.decision!=="return")||(request.body.note!==undefined&&typeof request.body.note!=="string"))return{status:400,body:{error:"invalid_request"}};
    const result=await options.commands.review({principal,taskId,decision:request.body.decision,note:request.body.note as string|undefined,reviewedAt:now(),correlationId:correlationId()});
    return result==="conflict"?{status:409,body:{error:"conflict"}}:{status:200,body:{status:result}};
   }
   return{status:405,body:{error:"method_not_allowed"}};
  }catch(e){return mapError(e)}
 };
}
function isEvidence(v:unknown):v is EvidenceReference{
 if(!object(v))return false;
 return typeof v.reference==="string"&&typeof v.mediaType==="string"&&typeof v.sizeBytes==="number"&&typeof v.sha256==="string";
}
