import {useEffect,useRef,useState} from "react";
import {Pressable,View} from "react-native";
import type {MvpApiClient} from "@beauty-platform/types";
import {AppText as Text} from "./ui";

const labels={CREATED:"Oluşturuldu",CLICKED:"Tıklandı",SIGNED_UP:"Kayıt oldu",QUALIFIED:"Koşulları karşıladı",CONVERTED:"Dönüşüm kaydı",REWARDED:"Ödüllendirildi",EXPIRED:"Süresi doldu",REJECTED:"Reddedildi",CANCELLED:"İptal edildi",REVERSED:"Geri alındı",FRAUD_REVIEW:"İnceleme altında"} as const;
type State=keyof typeof labels;
type Summary={since:string;until:string;total:number;states:{state:State;count:number}[]};
export function parseReferralSummary(input:unknown):Summary|null{
  if(!input || typeof input!=="object")return null;
  const r=input as Record<string,unknown>;
  const count=(v:unknown):v is number=>typeof v==="number" && Number.isSafeInteger(v) && v>=0;
  if(r.metric!=="REFERRAL_RECORD_CURRENT_STATE" || typeof r.since!=="string" || typeof r.until!=="string" ||
    Date.parse(r.until)-Date.parse(r.since)!==30*86400000 || !count(r.total) || !Array.isArray(r.states) || r.states.length>11)return null;
  const seen=new Set<State>(),states:Summary["states"]=[];
  let total=0;
  for(const item of r.states){
    if(!item || typeof item!=="object" || typeof item.state!=="string" || !Object.prototype.hasOwnProperty.call(labels,item.state) || !count(item.count))return null;
    const state=item.state as State;
    if(seen.has(state))return null;
    seen.add(state);total+=item.count;
    if(!Number.isSafeInteger(total))return null;
    states.push({state,count:item.count});
  }
  return total===r.total?{since:r.since,until:r.until,total,states}:null;
}
type Props={api:MvpApiClient;businessId:string;busy:boolean;run:(action:()=>Promise<void>)=>Promise<void>};
export function GrowthReferralSummary(props:Props){return <Panel key={props.businessId} {...props}/>;}
function Panel({api,businessId,busy,run}:Props){
  const [data,setData]=useState<Summary|null>(null),[failed,setFailed]=useState(false);
  const epoch=useRef(0),locked=useRef(false);
  useEffect(()=>{setData(null);setFailed(false);return()=>{epoch.current++;locked.current=false;};},[api]);
  async function load(){
    if(locked.current)return;
    locked.current=true;const current=++epoch.current;
    setData(null);setFailed(false);
    try{
      const value=parseReferralSummary(await api.request<unknown>(`/businesses/${encodeURIComponent(businessId)}/growth/referrals/summary`));
      if(current!==epoch.current)return;
      if(!value){setFailed(true);return;}setData(value);
    }catch(e){if(current===epoch.current){setFailed(true);throw e;}}
    finally{if(current===epoch.current)locked.current=false;}
  }
  return <View style={{gap:8}}>
    <Text>Referans kayıtları · Son 30 gün</Text>
    <Pressable accessibilityRole="button" disabled={busy} onPress={()=>void run(load)}><Text>Referans özetini yükle</Text></Pressable>
    {failed && <Text accessibilityRole="alert">Referans özeti doğrulanamadı.</Text>}
    {data && <>
      <Text>Toplam referans kaydı: {data.total}</Text>
      {data.states.map(row=><Text key={row.state}>{labels[row.state]}: {row.count}</Text>)}
      <Text>Her kayıt yalnızca güncel durumunda sayılır. Bu bir dönüşüm hunisi, doğrulanmış müşteri sayısı veya gelir değildir.</Text>
    </>}
  </View>;
}
