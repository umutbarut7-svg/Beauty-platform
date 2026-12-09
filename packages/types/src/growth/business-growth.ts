export * from "./social-growth-summary.js";
export * from "./growth-summary-validation.js";
export * from "./growth-customer-metrics.js";
export * from "./growth-referral-validation.js";
export * from "./service-share.js";
import {parseGrowthSummary} from "./growth-summary-validation.js";
import {parseBookingSummary,parseRetentionSummary} from "./growth-customer-metrics.js";
import {parseReferralSummary} from "./growth-referral-validation.js";
import type {MvpApiClient} from "../mvp-client.js";
import {object,resourceId} from "../finance/financial-cash.js";
const count=(v:unknown):v is string=>typeof v==="string"&&/^(0|[1-9][0-9]{0,18})$/.test(v);
export function parseBookingCohort(input:unknown){
 const r=object(input);
 if(r.metric!=="CREATED_BOOKING_COHORT_CURRENT_OUTCOME"||r.channelAttribution!=="NOT_VERIFIED"||typeof r.since!=="string"||typeof r.until!=="string"||Date.parse(r.until)-Date.parse(r.since)!==30*86400000||
 !count(r.total)||!count(r.completed)||!count(r.cancelled)||!count(r.noShow)||!count(r.open)||!count(r.unresolved))throw new Error("Invalid booking cohort");
 const total=BigInt(r.total),unresolved=BigInt(r.unresolved);
 if([r.completed,r.cancelled,r.noShow,r.open,r.unresolved].reduce((a,v)=>a+BigInt(v),0n)!==total||
 r.dataState!==(total===0n?"NO_OBSERVED_BOOKINGS":unresolved>0n?"REVIEW_REQUIRED":"OBSERVED"))throw new Error("Inconsistent booking cohort");
 return {since:r.since,until:r.until,total:r.total,completed:r.completed,cancelled:r.cancelled,noShow:r.noShow,open:r.open,unresolved:r.unresolved,dataState:r.dataState};
}
export function parseGrowthDashboard(raw:unknown,businessId:string){
 const r=object(raw);
 if(!resourceId(businessId)||r.businessId!==businessId)throw new Error("Growth scope mismatch");
 const attribution=parseGrowthSummary(r.attribution),bookings=parseBookingSummary(r.bookings),retention=parseRetentionSummary(r.retention),referrals=parseReferralSummary(r.referrals),cohort=parseBookingCohort(r.cohort);
 if(!attribution||!bookings||!retention||!referrals)throw new Error("Invalid growth dashboard");
 return {businessId,attribution,bookings,retention,referrals,cohort};
}
export type Dashboard=ReturnType<typeof parseGrowthDashboard>;
export async function readGrowthDashboard(api:Pick<MvpApiClient,"request">,businessId:string){
 if(!resourceId(businessId))throw new Error("Invalid business");
 return parseGrowthDashboard(await api.request<unknown>("/businesses/"+businessId+"/growth/dashboard"),businessId);
}
export async function readShareCandidates(api:Pick<MvpApiClient,"request">,businessId:string){
 if(!resourceId(businessId))throw new Error("Invalid business");
 const raw=await api.request<unknown>("/businesses/"+businessId+"/services");
 if(!Array.isArray(raw)||raw.length>500)throw new Error("Service list unavailable");
 const seen=new Set<string>();
 return raw.map(v=>{const r=object(v);if(r.businessId!==businessId||!resourceId(r.id)||seen.has(r.id)||typeof r.name!=="string"||!r.name.trim()||r.name.length>500||typeof r.isActive!=="boolean"||typeof r.isBookable!=="boolean")throw new Error("Invalid service scope");seen.add(r.id);return {id:r.id,name:r.name,available:r.isActive&&r.isBookable};}).filter(r=>r.available);
}
