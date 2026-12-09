import type {MvpApiClient} from "./mvp-client.js";
import {APPOINTMENT_STATUSES,canTransitionAppointment,type AppointmentStatus} from "./index.js";
import {object,resourceId,currencyCode} from "./finance/financial-cash.js";
import {validDay} from "./finance/daily-close.js";
type Api=Pick<MvpApiClient,"request">;
const path=(businessId:string)=>{
 if(!resourceId(businessId))throw new Error("Invalid appointment scope");
 return "/businesses/"+businessId+"/appointments";
};
const instant=(v:unknown):v is string=>typeof v==="string"&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const status=(v:unknown):v is AppointmentStatus=>APPOINTMENT_STATUSES.some(s=>s===v);
const name=(v:unknown)=>{if(typeof v!=="string"||v.length>500)throw new Error("Invalid appointment label");return v;};
const nullableName=(v:unknown)=>v===null?null:name(v);
export function parseDayAppointment(input:unknown,businessId:string){
 const r=object(input);
 if(r.businessId!==businessId||!resourceId(r.id)||!status(r.status)||!instant(r.startsAt)||!instant(r.endsAt)||!instant(r.updatedAt)||
    Date.parse(r.endsAt)<=Date.parse(r.startsAt)||typeof r.price!=="string"||!/^\d{1,12}(?:\.\d{1,2})?$/.test(r.price)||
    !(r.businessCustomerId===null||resourceId(r.businessCustomerId)))throw new Error("Appointment scope or value mismatch");
 const customer=r.businessCustomer===null?null:object(r.businessCustomer);
 if((customer===null)!==(r.businessCustomerId===null))throw new Error("Invalid customer linkage");
 return {id:r.id,businessId,status:r.status,startsAt:r.startsAt,endsAt:r.endsAt,updatedAt:r.updatedAt,price:r.price,currency:currencyCode(r.currency),
  serviceName:name(object(r.service).name),locationName:r.location===null?null:name(object(r.location).name),
  staffName:r.staff===null?null:name(object(r.staff).displayName),customerName:customer?[nullableName(customer.firstName),nullableName(customer.lastName)].filter(Boolean).join(" "):null};
}
export type DayAppointment=ReturnType<typeof parseDayAppointment>;
export function parseAppointmentDay(input:unknown,businessId:string,day:string,timezone:string,after?:string){
 const r=object(input);
 if(r.businessId!==businessId||r.day!==day||r.timezone!==timezone||!validDay(day)||
    !Array.isArray(r.items)||r.items.length>50||!(r.nextCursor===null||resourceId(r.nextCursor)))throw new Error("Invalid appointment day");
 const local=new Intl.DateTimeFormat("en-CA",{year:"numeric",month:"2-digit",day:"2-digit",timeZone:timezone});
 const items=r.items.map(v=>parseDayAppointment(v,businessId));
 for(const item of items){
  const parts=local.formatToParts(new Date(item.startsAt));
  const part=(type:string)=>parts.find(p=>p.type===type)?.value;
  if([part("year"),part("month"),part("day")].join("-")!==day||item.id===after)throw new Error("Appointment day scope mismatch");
 }
 if(new Set(items.map(v=>v.id)).size!==items.length||(r.nextCursor!==null&&(items.length!==50||items.at(-1)?.id!==r.nextCursor)))throw new Error("Invalid appointment cursor");
 return {items,nextCursor:r.nextCursor};
}
export async function readAppointmentDay(api:Api,businessId:string,day:string,timezone:string,after?:string){
 if(!validDay(day)||(after!==undefined&&!resourceId(after)))throw new Error("Invalid appointment day query");
 return parseAppointmentDay(await api.request<unknown>(path(businessId)+"/day?day="+day+(after?"&after="+after:"")),businessId,day,timezone,after);
}
export async function readAppointmentHistory(api:Api,businessId:string,appointmentId:string){
 if(!resourceId(appointmentId))throw new Error("Invalid appointment ID");
 const raw=await api.request<unknown>(path(businessId)+"/"+appointmentId+"/status-history");
 if(!Array.isArray(raw))throw new Error("Invalid appointment history");
 const rows=raw.map(v=>{
  const r=object(v);
  if(r.businessId!==businessId||r.appointmentId!==appointmentId||!resourceId(r.id)||!status(r.toStatus)||
     !(r.fromStatus===null||status(r.fromStatus))||!instant(r.changedAt)||!(r.reason===null||typeof r.reason==="string"))throw new Error("Appointment history scope mismatch");
  return {id:r.id,fromStatus:r.fromStatus,toStatus:r.toStatus,changedAt:r.changedAt,reason:r.reason};
 });
 if(new Set(rows.map(v=>v.id)).size!==rows.length)throw new Error("Duplicate appointment history");
 return rows;
}
export async function changeAppointmentStatus(api:Api,businessId:string,item:DayAppointment,target:AppointmentStatus,reason:string){
 if(item.businessId!==businessId||!resourceId(item.id)||!status(item.status)||!instant(item.updatedAt)||!status(target)||
    !canTransitionAppointment(item.status,target)||reason!==reason.trim()||reason.length>500||
    ((target==="CANCELLED"||target==="NO_SHOW")&&!reason))throw new Error("Invalid appointment transition");
 const r=object(await api.request<unknown>(path(businessId)+"/"+item.id+"/status","PATCH",{status:target,expectedStatus:item.status,expectedUpdatedAt:item.updatedAt,...(reason?{reason}:{})}));
 if(r.businessId!==businessId||r.id!==item.id||r.status!==target||!instant(r.updatedAt))throw new Error("Appointment status receipt mismatch");
}
