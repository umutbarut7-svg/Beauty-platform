import {useEffect,useRef,useState} from "react";
import {Pressable,View} from "react-native";
import type {MvpApiClient} from "@beauty-platform/types";
import {AppText as Text,palette} from "./ui";
import {readReviewQueue,cancelPreparedReview,REASONS,type ReviewItem,type ReviewReason} from "./recovery-review";
type Props={api:MvpApiClient;authScopeKey:string;businessId:string;busy:boolean;run:(action:()=>Promise<void>)=>Promise<void>};
const reasonLabels:Record<ReviewReason,string>={OPERATOR_UNAVAILABLE:"Operatöre ulaşılamıyor",DUPLICATE_PREPARATION:"Tekrarlanan hazırlık",ENTRY_CORRECTION:"Giriş düzeltmesi"};
const kindLabels:Record<string,string>={open:"Kasa açılışı",close:"Kasa kapanışı",movement:"Nakit hareketi",collection:"Tahsilat",ticket:"Adisyon",return:"İade","staff-commission":"Personel komisyonu","staff-rate":"Komisyon oranı","staff-bonus":"Prim","staff-payment":"Personel ödemesi",UNKNOWN:"Bilinmeyen işlem"};
export function RecoveryReview(props:Props){
 if(!props.authScopeKey.trim())return null;
 return <Panel key={JSON.stringify([props.authScopeKey,props.businessId])} {...props}/>;
}
function Panel({api,businessId,busy,run}:Props){
 const [page,setPage]=useState<Awaited<ReturnType<typeof readReviewQueue>>|null>(null);
 const [draft,setDraft]=useState<ReviewItem|null>(null);
 const [reason,setReason]=useState<ReviewReason|null>(null);
 const [message,setMessage]=useState("");
 const epoch=useRef(0),locked=useRef(false);
 useEffect(()=>{setPage(null);setDraft(null);setReason(null);setMessage("");return()=>{epoch.current++;locked.current=false;};},[api]);
 async function load(more=false){
  if(locked.current||(more&&!page?.nextCursor))return;
  locked.current=true;const current=++epoch.current;
  setDraft(null);setReason(null);setMessage("");
  if(!more)setPage(null);
  try{
   const next=await readReviewQueue(api,businessId,more?page!.nextCursor!:undefined);
   if(current===epoch.current){
    const seen=new Set(page?.items.map(v=>v.id)??[]);
    setPage({items:more?[...(page?.items??[]),...next.items.filter(v=>!seen.has(v.id))]:next.items,nextCursor:next.nextCursor});
   }
  }catch(error){if(current===epoch.current){setMessage("Yönetici kuyruğu açılamadı. Finans ve üye yönetim yetkisi gereklidir.");throw error;}}
  finally{if(current===epoch.current)locked.current=false;}
 }
 async function cancel(){
  if(!draft||!reason||draft.status!=="PREPARED"||locked.current)return;
  const item=draft,selected=reason;
  locked.current=true;const current=++epoch.current;setDraft(null);setReason(null);setPage(null);setMessage("");
  try{
   await cancelPreparedReview(api,businessId,item,selected);
   if(current===epoch.current){
    setMessage("Gönderilmemiş kayıt iptal edildi. Denetim kaydı oluşturuldu.");
    const next=await readReviewQueue(api,businessId);
    if(current===epoch.current)setPage(next);
   }
  }catch(error){if(current===epoch.current){setMessage("İptal sonucu doğrulanamadı. Kuyruğu yeniden okuyun; işlemi tekrarlamayın.");throw error;}}
  finally{if(current===epoch.current)locked.current=false;}
 }
 const link=(label:string,action:()=>void)=><Pressable accessibilityRole="button" disabled={busy} onPress={action} style={{paddingVertical:8}}><Text style={{color:palette.lavender}}>{label}</Text></Pressable>;
 return <View style={{gap:8}}>
  <Text style={{fontSize:18,fontWeight:"600"}}>Yönetici finansal işlem incelemesi</Text>
  <Text>İşletmedeki bekleyen işlem kayıtları. Gönderilmiş işlemler kanıt incelemesi olmadan iptal edilemez.</Text>
  {link("Bekleyen işlemleri yükle",()=>void run(()=>load()))}
  {message?<Text accessibilityRole="alert">{message}</Text>:null}
  {page&&!page.items.length&&<Text>Bekleyen işlem bulunamadı.</Text>}
  {page?.items.map(item=><View key={item.id} style={{gap:4}}>
   <Text>{kindLabels[item.kind]??item.kind} · {item.status==="PREPARED"?"Gönderilmedi":"Gönderilmiş olabilir"}</Text>
   <Text>Operatör: {item.actorId} · Kayıt: {item.id}</Text>
   <Text>{new Date(item.createdAt).toLocaleString("tr-TR")}</Text>
   {item.status==="PREPARED"&&!draft?link("Hazırlığı iptal etmeyi değerlendir",()=>{setDraft(item);setReason(null);}):item.status==="DISPATCHED"?<Text>İnceleme gerekli. Kilit korunuyor; fiziksel ödemeyi tekrarlamayın.</Text>:null}
  </View>)}
  {page?.nextCursor&&link("Daha eski bekleyen işlemler",()=>void run(()=>load(true)))}
  {draft&&<>
   <Text>İptal edilecek hazırlık: {kindLabels[draft.kind]??draft.kind} · {draft.id}</Text>
   <Text>Bu işlem yalnızca henüz gönderilmemiş sunucu kaydını iptal eder. Fiziksel para hareketini geri almaz.</Text>
   {REASONS.map(v=><Pressable key={v} accessibilityRole="button" accessibilityState={{selected:reason===v}} disabled={busy} onPress={()=>setReason(v)}><Text>{reason===v?"✓ ":""}{reasonLabels[v]}</Text></Pressable>)}
   {reason&&link("İptali onayla ve denetim kaydı oluştur",()=>void run(cancel))}
   {link("Vazgeç",()=>{setDraft(null);setReason(null);})}
  </>}
 </View>;
}
