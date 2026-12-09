"use client";
import {useState} from "react";
import {businessInventory as inventory,type CatalogProduct,type MvpApiClient} from "@beauty-platform/types";
type Props={api:MvpApiClient;businessId:string;timezone:string;busy:boolean;run:(action:()=>Promise<void>)=>Promise<void>};
const units={UNIT:"adet",ML:"ml",G:"g"};
// Compare decimal stock without binary floating-point rounding.
function scaled(value:string){const [whole,frac=""]=value.split(".");return BigInt(whole!)*1000n+BigInt(frac.padEnd(3,"0"));}
function date(value:string,zone:string){try{return new Intl.DateTimeFormat("tr-TR",{dateStyle:"short",timeStyle:"short",timeZone:zone}).format(new Date(value));}catch{return "Tarih doğrulanamadı";}}
export function BusinessInventory({api,businessId,timezone,busy,run}:Props){
 const [page,setPage]=useState<Awaited<ReturnType<typeof inventory.readProducts>>|null>(null);
 const [selected,setSelected]=useState<CatalogProduct|null>(null);
 const [history,setHistory]=useState<Awaited<ReturnType<typeof inventory.readMovements>>|null>(null);
 const btn=(title:string,action:()=>Promise<void>)=><button type="button" disabled={busy} onClick={()=>void run(action)}>{title}</button>;
 async function load(more=false){
  if(more&&!page?.nextCursor)return;
  const prior=more?page:null;setPage(null);setSelected(null);setHistory(null);
  const next=await inventory.readProducts(api,businessId,prior?.nextCursor??undefined);
  const seen=new Set(prior?.items.map(p=>p.id)??[]);
  setPage({items:[...(prior?.items??[]),...next.items.filter(p=>!seen.has(p.id))],nextCursor:next.nextCursor});
 }
 async function movements(more=false){
  if(!selected||(more&&!history?.nextCursor))return;
  const prior=more?history:null;setHistory(null);
  const next=await inventory.readMovements(api,businessId,selected.id,prior?.nextCursor??undefined);
  const seen=new Set(prior?.items.map(m=>m.id)??[]);
  setHistory({items:[...(prior?.items??[]),...next.items.filter(m=>!seen.has(m.id))],nextCursor:next.nextCursor});
 }
 return <section aria-label="Ürün ve stok yönetimi">
  <h3>Ürünler ve stok</h3><p>Mevcut ürün ve hareket kayıtlarını işletme kapsamında görüntüleyin. Stok değişiklikleri bu aşamada mobil işletme ekranından yapılır.</p>
  {btn("Ürünleri ve stokları yükle",()=>load())}
  {page&&<>
   {!page.items.length&&<p>Ürün bulunamadı.</p>}
   {page.items.map(p=><article key={p.id}>
    <h4>{p.name}</h4><p>{p.brand?p.brand+" · ":""}{p.sku}</p><p>{p.price} {p.currency}</p>
    <p>Stok: {p.stockQuantity} {units[p.unit]} · Uyarı eşiği: {p.lowStockThreshold} {units[p.unit]}</p>
    <p>{!p.isActive?"Pasif":scaled(p.stockQuantity)===0n?"Stok tükendi":scaled(p.stockQuantity)<=scaled(p.lowStockThreshold)?"Düşük stok":"Stok mevcut"} · {p.isPublic?"Müşteriye açık":"İşletmeye özel"}</p>
    <button type="button" aria-pressed={selected?.id===p.id} disabled={busy} onClick={()=>{setSelected(p);setHistory(null);}}>Hareket geçmişini seç</button>
   </article>)}
   {page.nextCursor&&btn("Diğer ürünleri yükle",()=>load(true))}
  </>}
  {selected&&<><h4>{selected.name} · Stok hareketleri</h4>{btn("Hareket geçmişini yükle",()=>movements())}
   {history&&<>{!history.items.length&&<p>Hareket bulunamadı.</p>}
    {history.items.map(m=><article key={m.id}><p>{m.direction==="IN"?"Giriş":"Çıkış"} · {m.quantity} {units[selected.unit]} · Sonraki stok {m.quantityAfter} · {m.reason}</p><p>{date(m.createdAt,timezone)}{m.serviceName?" · "+m.serviceName:""}</p></article>)}
    {history.nextCursor&&btn("Daha eski hareketler",()=>movements(true))}
   </>}
  </>}
 </section>;
}
