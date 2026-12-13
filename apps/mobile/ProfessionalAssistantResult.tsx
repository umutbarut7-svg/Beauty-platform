import { View } from "react-native";
import { AppText as Text } from "./ui";
import { professionalResultView } from "./professional-assistant-results";

type Props={kind:"professional_intelligence.context"|"professional_intelligence.timeline";result:unknown;skillNames:Readonly<Record<string,string>>;eventNames:Readonly<Record<string,string>>};
const sources={DECLARED:"Beyan edilen",OBSERVED:"Gözlemlenen",DERIVED:"Verilerden türetilen",INFERRED:"Çıkarım",VERIFIED:"Kanıt durumu doğrulanmış"} as const;
type Source=keyof typeof sources;
export function professionalTimelineView(input:unknown){
  if(!Array.isArray(input))return null;
  const items:{eventType:string;sourceType:Source;occurredAt:string}[]=[];
  for(const value of input.slice(0,20)){
    if(!value || typeof value!=="object" || Array.isArray(value))continue;
    const r=value as Record<string,unknown>;
    if(typeof r.eventType!=="string" || !/^[A-Za-z0-9_ -]{1,80}$/.test(r.eventType) ||
      typeof r.sourceType!=="string" || !Object.prototype.hasOwnProperty.call(sources,r.sourceType) ||
      typeof r.occurredAt!=="string" || !Number.isFinite(Date.parse(r.occurredAt)))continue;
    items.push({eventType:r.eventType,sourceType:r.sourceType as Source,occurredAt:r.occurredAt});
  }
  return items;
}
function label(map:Readonly<Record<string,string>>,key:string,fallback:string){
  return Object.prototype.hasOwnProperty.call(map,key) && typeof map[key]==="string" && map[key].trim()?map[key]:fallback;
}
// Parent must provide the authorized self-scoped response and actual tool identity.
export function ProfessionalAssistantResult({kind,result,skillNames,eventNames}:Props){
  if(kind==="professional_intelligence.timeline"){
    const items=professionalTimelineView(result);
    return <View style={{gap:8}}>
      <Text>Mesleki gelişim geçmişi</Text>
      {!items?.length && <Text>Gösterilebilir gelişim kaydı bulunamadı.</Text>}
      {items?.map((item,index)=><Text key={index}>{label(eventNames,item.eventType,"Gelişim kaydı")} · {sources[item.sourceType]} · {new Date(item.occurredAt).toLocaleDateString("tr-TR")}</Text>)}
    </View>;
  }
  const view=professionalResultView(result);
  return <View style={{gap:8}}>
    <Text>Mesleki beceriler</Text>
    {view.state!=="available" && <Text>Gösterilebilir yeterli beceri bilgisi yok.</Text>}
    {view.skills.map((item,index)=><Text key={index}>{label(skillNames,item.skillCode,"Beceri")} · {item.evidenceCount} kanıt kaydı · {item.verified?"Kanıt durumu doğrulanmış":"Doğrulanmamış"}</Text>)}
    <Text>Uzmanlık alanları</Text>
    {view.specializations.map((item,index)=><Text key={index}>{label(skillNames,item.skillCode,"Uzmanlık alanı")}</Text>)}
    {view.truncated && <Text>İlk 50 kayıt değerlendirildi.</Text>}
    <Text>Bu bilgiler resmi mesleki yeterlilik, lisans veya akreditasyon değildir.</Text>
  </View>;
}
