import { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import type { MvpApiClient } from "@beauty-platform/types";
import { AppText as Text } from "./ui";

type BookingSummary = { since:string; until:string; bookings:string; customers:string; firstObservedCustomers:string };
export function parseBookingSummary(input:unknown):BookingSummary|null {
  if (!input || typeof input !== "object") return null;
  const r=input as Record<string,unknown>;
  const count=(v:unknown):v is string => typeof v==="string" && /^(0|[1-9][0-9]{0,18})$/.test(v);
  const date=(v:unknown):v is string => typeof v==="string" && Number.isFinite(Date.parse(v));
  if (r.metric!=="COMPLETED_BOOKINGS" || !date(r.since) || !date(r.until) ||
      Date.parse(r.until)<=Date.parse(r.since) || !count(r.bookings) ||
      !count(r.customers) || !count(r.firstObservedCustomers)) return null;
  const le=(a:string,b:string)=>a.length<b.length || (a.length===b.length && a<=b);
  if (!le(r.firstObservedCustomers,r.customers) || !le(r.customers,r.bookings)) return null;
  return {since:r.since,until:r.until,bookings:r.bookings,customers:r.customers,firstObservedCustomers:r.firstObservedCustomers};
}
type Props={api:MvpApiClient;businessId:string;busy:boolean;run:(action:()=>Promise<void>)=>Promise<void>};
export function GrowthBookingSummary(props:Props) {
  return <BookingSummaryPanel key={props.businessId} {...props}/>;
}
function BookingSummaryPanel({api,businessId,busy,run}:Props) {
  const [data,setData]=useState<BookingSummary|null>(null);
  const [error,setError]=useState(false);
  const epoch=useRef(0);
  const locked=useRef(false);
  useEffect(()=>{setData(null);setError(false);return ()=>{epoch.current++;locked.current=false;};},[api]);
  async function load() {
    if(locked.current)return;
    locked.current=true;
    const current=++epoch.current;
    setData(null);setError(false);
    try {
      const value=parseBookingSummary(await api.request<unknown>(
        `/businesses/${encodeURIComponent(businessId)}/growth/bookings/summary`));
      if(current!==epoch.current)return;
      if(!value){setError(true);return;}
      setData(value);
    } catch(e) {
      if(current===epoch.current){setError(true);throw e;}
    } finally {if(current===epoch.current)locked.current=false;}
  }
  return <View style={{gap:8}}>
    <Text>Gerçekleşen hizmetler · Son 30 gün</Text>
    <Pressable accessibilityRole="button" disabled={busy} onPress={()=>void run(load)}>
      <Text>Randevu ölçümlerini yükle</Text>
    </Pressable>
    {error && <Text accessibilityRole="alert">Randevu özeti doğrulanamadı.</Text>}
    {data && <>
      <Text>Tamamlanan randevular: {data.bookings}</Text>
      <Text>Hizmet alan farklı müşteri kayıtları: {data.customers}</Text>
      <Text>İlk tamamlanmış hizmeti bu dönemde gözlenen müşteri kayıtları: {data.firstObservedCustomers}</Text>
      <Text>Bu sayılar sosyal kanal dönüşümü veya tahsilat değildir. Geçmiş kayıtların kapsamına bağlıdır.</Text>
    </>}
  </View>;
}
