"use client";
import {useState} from "react";
import {businessAppointments as appointments,nextAppointmentStatuses,type AppointmentStatus,type MvpApiClient} from "@beauty-platform/types";
type Props={api:MvpApiClient;businessId:string;timezone:string;busy:boolean;run:(action:()=>Promise<void>)=>Promise<void>};
const labels:Record<AppointmentStatus,string>={PENDING:"Bekliyor",CONFIRMED:"Onaylandı",CHECKED_IN:"Geldi",IN_PROGRESS:"Hizmet başladı",COMPLETED:"Tamamlandı",CANCELLED:"İptal",NO_SHOW:"Gelmedi"};
const local=(v:string,z:string)=>new Intl.DateTimeFormat("tr-TR",{dateStyle:"short",timeStyle:"short",timeZone:z}).format(new Date(v));
export function BusinessAppointments({api,businessId,timezone,busy,run}:Props){
 const [day,setDay]=useState("");
 const [page,setPage]=useState<Awaited<ReturnType<typeof appointments.readAppointmentDay>>|null>(null);
 const [history,setHistory]=useState<{id:string;items:Awaited<ReturnType<typeof appointments.readAppointmentHistory>>}|null>(null);
 const [draft,setDraft]=useState<{item:appointments.DayAppointment;target:AppointmentStatus}|null>(null);
 const [reason,setReason]=useState(""),[message,setMessage]=useState("");
 const btn=(label:string,action:()=>Promise<void>)=><button type="button" disabled={busy} onClick={()=>void run(action)}>{label}</button>;
 async function load(more=false){
  if(more&&!page?.nextCursor)return;
  const prior=more?page:null;setPage(null);setHistory(null);setDraft(null);setReason("");setMessage("");
  const next=await appointments.readAppointmentDay(api,businessId,day,timezone,prior?.nextCursor??undefined);
  const seen=new Set(prior?.items.map(v=>v.id)??[]);
  setPage({items:[...(prior?.items??[]),...next.items.filter(v=>!seen.has(v.id))],nextCursor:next.nextCursor});
 }
 async function confirm(){
  if(!draft)return;
  const current=draft,why=reason.trim();setDraft(null);setPage(null);setHistory(null);setReason("");
  setMessage("İşlem sonucu doğrulanana kadar yeni durum değişikliği yapmayın.");
  await appointments.changeAppointmentStatus(api,businessId,current.item,current.target,why);
  const next=await appointments.readAppointmentDay(api,businessId,day,timezone);
  setPage(next);setMessage("Durum değişikliği kaydedildi; liste yenilendi.");
 }
 return <section aria-label="Randevu yönetimi">
  <h3>Randevu ve hizmet operasyonları</h3>
  <p>İşletme yerel günü · {timezone}. Yalnızca yetkili randevular gösterilir.</p>
  <label>Randevu günü<input type="date" value={day} disabled={busy} onChange={e=>{setDay(e.target.value);setPage(null);setHistory(null);setDraft(null);setReason("");setMessage("");}}/></label>
  {btn("Günün randevularını yükle",()=>load())}
  {message&&<p role="status">{message}</p>}
  {page&&<>
   {!page.items.length&&<p>Bu güne ait randevu bulunamadı.</p>}
   {page.items.map(item=><article key={item.id}>
    <h4>{item.serviceName} · {labels[item.status]}</h4>
    <p>{local(item.startsAt,timezone)} – {local(item.endsAt,timezone)}</p>
    <p>{item.customerName||"Müşteri profili"} · {item.staffName??"Uzman belirtilmedi"} · {item.locationName??"Konum belirtilmedi"}</p>
    <p>Randevu bedeli: {item.price} {item.currency}</p>
    {btn("Durum geçmişi",async()=>{setHistory(null);setHistory({id:item.id,items:await appointments.readAppointmentHistory(api,businessId,item.id)});})}
    {history?.id===item.id&&<>{!history.items.length&&<p>Geçmiş kaydı yok.</p>}{history.items.map(h=><p key={h.id}>{h.fromStatus?labels[h.fromStatus]+" → ":""}{labels[h.toStatus]} · {local(h.changedAt,timezone)}{h.reason?" · "+h.reason:""}</p>)}</>}
    {!draft&&nextAppointmentStatuses(item.status).map(target=><button key={target} type="button" disabled={busy} onClick={()=>{setDraft({item,target});setReason("");}}>{labels[target]} olarak işaretle</button>)}
   </article>)}
   {page.nextCursor&&!draft&&btn("Diğer randevuları yükle",()=>load(true))}
  </>}
  {draft&&<article>
   <h4>Durum değişikliğini onayla</h4>
   <p>{draft.item.serviceName} · {local(draft.item.startsAt,timezone)} · {labels[draft.item.status]} → {labels[draft.target]}</p>
   <label>İşlem açıklaması<textarea maxLength={500} disabled={busy} value={reason} onChange={e=>setReason(e.target.value)}/></label>
   <p>Randevu durumu değişecektir. Tahsilat veya iade kaydı oluşturulmaz. Kayıt değişmişse işlem reddedilir.</p>
   <button type="button" disabled={busy||((draft.target==="CANCELLED"||draft.target==="NO_SHOW")&&!reason.trim())} onClick={()=>void run(confirm)}>Durumu onayla</button>
   <button type="button" disabled={busy} onClick={()=>{setDraft(null);setReason("");}}>Vazgeç</button>
  </article>}
 </section>;
}
