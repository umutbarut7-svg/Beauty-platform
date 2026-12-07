import { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import type { MvpApiClient } from "@beauty-platform/types";
import { AppText as Text } from "./ui";

type Retention = {since:string;boundary:string;until:string;cohort:number;returned:number;notReturnedInWindow:number};
export function parseRetentionSummary(input:unknown):Retention|null {
  if (!input || typeof input !== "object") return null;
  const r=input as Record<string,unknown>;
  const date=(v:unknown):v is string=>typeof v==="string" && Number.isFinite(Date.parse(v));
  const count=(v:unknown):number|null=>typeof v==="string" && /^(0|[1-9][0-9]{0,15})$/.test(v) && Number.isSafeInteger(Number(v)) ? Number(v):null;
  if(r.metric!=="ADJACENT_PERIOD_REPEAT_CUSTOMERS" || !date(r.since) || !date(r.boundary) || !date(r.until))return null;
  if(Date.parse(r.boundary)-Date.parse(r.since)!==30*86400000 || Date.parse(r.until)-Date.parse(r.boundary)!==30*86400000)return null;
  const cohort=count(r.cohort),returned=count(r.returned),notReturnedInWindow=count(r.notReturnedInWindow);
  if(cohort===null || returned===null || notReturnedInWindow===null || returned>cohort || cohort-returned!==notReturnedInWindow)return null;
  return {since:r.since,boundary:r.boundary,until:r.until,cohort,returned,notReturnedInWindow};
}
type Props={api:MvpApiClient;businessId:string;busy:boolean;run:(action:()=>Promise<void>)=>Promise<void>};
export function GrowthRetentionSummary(props:Props){
  return <Panel key={props.businessId} {...props}/>;
}
function Panel({api,businessId,busy,run}:Props){
  const [data,setData]=useState<Retention|null>(null);
  const [failed,setFailed]=useState(false);
  const epoch=useRef(0),locked=useRef(false);
  useEffect(()=>{setData(null);setFailed(false);return()=>{epoch.current++;locked.current=false;};},[api]);
  async function load(){
    if(locked.current)return;
    locked.current=true;
    const current=++epoch.current;
    setData(null);setFailed(false);
    try{
      const value=parseRetentionSummary(await api.request<unknown>(`/businesses/${encodeURIComponent(businessId)}/growth/retention/summary`));
      if(current!==epoch.current)return;
      if(!value){setFailed(true);return;}
      setData(value);
    }catch(e){if(current===epoch.current){setFailed(true);throw e;}}
    finally{if(current===epoch.current)locked.current=false;}
  }
  return <View style={{gap:8}}>
    <Text>Tekrar hizmet alma · Ardışık 30 günlük dönemler</Text>
    <Pressable accessibilityRole="button" disabled={busy} onPress={()=>void run(load)}><Text>Sadakat ölçümlerini yükle</Text></Pressable>
    {failed && <Text accessibilityRole="alert">Sadakat özeti doğrulanamadı.</Text>}
    {data && <>
      <Text>Önceki dönem müşteri kayıtları: {data.cohort}</Text>
      <Text>Sonraki dönemde tekrar hizmet alanlar: {data.returned}</Text>
      <Text>Bu dönemde tekrar hizmet almayanlar: {data.notReturnedInWindow}</Text>
      <Text>Tekrar hizmet alma oranı: {data.cohort ? (100*data.returned/data.cohort).toFixed(1)+"%" : "Hesaplanamadı"}</Text>
      <Text>Bu ölçüm müşteri kaybı veya kampanya uygunluğu anlamına gelmez.</Text>
    </>}
  </View>;
}
