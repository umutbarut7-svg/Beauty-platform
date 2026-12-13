import { View } from "react-native";
import { AppText as Text } from "./ui";
import { businessResultCards } from "./assistant-result-cards";

type Kind="business_intelligence.insights"|"business_intelligence.opportunities"|"business_intelligence.recommendations"|"marketplace.demand"|"marketplace.capacity";
type Props={kind:Kind;result:unknown;categoryNames:Readonly<Record<string,string>>};
const headings={ "business_intelligence.insights":"İşletme analizleri","business_intelligence.opportunities":"Müşteri kazanım fırsatları","business_intelligence.recommendations":"Büyüme önerileri","marketplace.demand":"Hizmet talebi gözlemleri","marketplace.capacity":"Kapasite gözlemleri"} as const;
export function marketplaceObservationView(input:unknown,kind:"marketplace.demand"|"marketplace.capacity"){
  if(!Array.isArray(input))return [];
  const rows:{observedAt:string;slots?:number}[]=[];
  for(const item of input.slice(0,20)){
    if(!item || typeof item!=="object" || Array.isArray(item))continue;
    const r=item as Record<string,unknown>;
    if(typeof r.observedAt!=="string" || !Number.isFinite(Date.parse(r.observedAt)))continue;
    if(kind==="marketplace.capacity"){
      if(typeof r.availableSlots!=="number" || !Number.isSafeInteger(r.availableSlots) || r.availableSlots<0)continue;
      rows.push({observedAt:r.observedAt,slots:r.availableSlots});
    }else if(typeof r.signalType==="string" && /^[A-Za-z0-9_ -]{1,80}$/.test(r.signalType)){
      rows.push({observedAt:r.observedAt});
    }
  }
  return rows;
}
// Parent supplies actual tool identity and authorized business-scoped response.
// Observations are historical, not live booking availability or verified conversions.
export function BusinessAssistantResult({kind,result,categoryNames}:Props){
  if(kind==="marketplace.demand" || kind==="marketplace.capacity"){
    const rows=marketplaceObservationView(result,kind);
    return <View style={{gap:8}}>
      <Text>{headings[kind]}</Text>
      {!rows.length && <Text>Gösterilebilir gözlem bulunamadı.</Text>}
      {rows.map((row,index)=><Text key={index}>{new Date(row.observedAt).toLocaleString("tr-TR")} · {row.slots===undefined?"Talep sinyali kaydı":`Gözlemdeki boş kapasite: ${row.slots}`}</Text>)}
      <Text>Geçmiş gözlemler farklı dönemleri kapsayabilir; toplanmaz. Güncel müsaitlik veya doğrulanmış müşteri talebi değildir.</Text>
    </View>;
  }
  const expected=kind==="business_intelligence.insights"?"insight":kind==="business_intelligence.opportunities"?"opportunity":"recommendation";
  const cards=businessResultCards(result).filter(card=>card.kind===expected);
  return <View style={{gap:8}}>
    <Text>{headings[kind]}</Text>
    {!cards.length && <Text>Gösterilebilir analiz kaydı bulunamadı.</Text>}
    {cards.map((card,index)=>{
      const label=Object.prototype.hasOwnProperty.call(categoryNames,card.category) && typeof categoryNames[card.category]==="string" && categoryNames[card.category].trim()?categoryNames[card.category]:"Analiz kaydı";
      return <Text key={index}>{label} · {new Date(card.observedAt).toLocaleDateString("tr-TR")}</Text>;
    })}
    <Text>Analizler tahmini fırsatlardır; gelir garantisi veya otomatik kampanya değildir.</Text>
  </View>;
}
