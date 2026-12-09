import type {MvpApiClient} from "@beauty-platform/types";
import {object,resourceId} from "./financial-cash";
type Api=Pick<MvpApiClient,"request">;
export const REASONS=["OPERATOR_UNAVAILABLE","DUPLICATE_PREPARATION","ENTRY_CORRECTION"] as const;
export type ReviewReason=typeof REASONS[number];
const path=(businessId:string)=>{
 if(!resourceId(businessId))throw new Error("Invalid review scope");
 return "/businesses/"+businessId+"/financial/recovery-review";
};
const date=(v:unknown):v is string=>typeof v==="string"&&Number.isFinite(Date.parse(v));
export function parseReviewPage(input:unknown,businessId:string,after?:string){
 const r=object(input);
 if(r.businessId!==businessId||!Array.isArray(r.items)||r.items.length>30||!(r.nextCursor===null||resourceId(r.nextCursor)))throw new Error("Invalid review page");
 const items=r.items.map((v:unknown)=>{
  const c=object(v);
  if(c.businessId!==businessId||!resourceId(c.id)||!resourceId(c.actorId)||c.id===after||
    (c.domain!=="CASH"&&c.domain!=="SALES")||(c.status!=="PREPARED"&&c.status!=="DISPATCHED")||
    typeof c.kind!=="string"||!["open","close","movement","collection","ticket","return","staff-commission","staff-rate","staff-bonus","staff-payment","UNKNOWN"].includes(c.kind)||
    !date(c.createdAt)||!date(c.updatedAt)||Date.parse(c.updatedAt)<Date.parse(c.createdAt))throw new Error("Invalid review item");
  return {id:c.id,actorId:c.actorId,domain:c.domain as "CASH"|"SALES",status:c.status as "PREPARED"|"DISPATCHED",kind:c.kind,createdAt:c.createdAt,updatedAt:c.updatedAt};
 });
 if(new Set(items.map(v=>v.id)).size!==items.length||(r.nextCursor!==null&&(items.length!==30||items.at(-1)?.id!==r.nextCursor)))throw new Error("Invalid review cursor");
 return {items,nextCursor:r.nextCursor};
}
export type ReviewItem=ReturnType<typeof parseReviewPage>["items"][number];
export async function readReviewQueue(api:Api,businessId:string,after?:string){
 if(after!==undefined&&!resourceId(after))throw new Error("Invalid review cursor");
 return parseReviewPage(await api.request<unknown>(path(businessId)+(after?"?after="+after:"")),businessId,after);
}
export async function cancelPreparedReview(api:Api,businessId:string,item:ReviewItem,reason:ReviewReason){
 if(item.status!=="PREPARED"||!resourceId(item.id)||!REASONS.some(v=>v===reason))throw new Error("Only undispatched operations can be cancelled");
 const r=object(await api.request<unknown>(path(businessId)+"/"+item.id+"/cancel-prepared","POST",{reason}));
 if(r.businessId!==businessId||r.id!==item.id||r.status!=="CANCELLED"||r.reason!==reason)throw new Error("Invalid cancellation receipt");
}
