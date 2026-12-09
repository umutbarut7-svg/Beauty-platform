"use client";
import {useState} from "react";
import {financialCash,dailyClose,financialReconciliation,financialForecast,staffFinance,tenderLinks,recoveryReview,formatMinorUnits,type MvpApiClient} from "@beauty-platform/types";
type Props={api:MvpApiClient;businessId:string;busy:boolean;run:(action:()=>Promise<void>)=>Promise<void>};
const money=(v:string|null|undefined,currency:string)=>v==null?"—":currency==="TRY"?formatMinorUnits(v,currency):v+" "+currency+" (alt birim)";
const tenderName=(v:string|null)=>v==="CASH"?"Nakit":v==="POS"?"POS":v==="BANK_TRANSFER"?"Havale":"Bilinmiyor";
export function BusinessFinance({api,businessId,busy,run}:Props){
 const [summary,setSummary]=useState<financialReconciliation.RevenueSummary|null>(null);
 const [cash,setCash]=useState<financialCash.CashSnapshot|null>(null);
 const [day,setDay]=useState(""),[daily,setDaily]=useState<dailyClose.DailyReport|null>(null);
 const [horizon,setHorizon]=useState<financialForecast.ForecastHorizon>(30),[forecast,setForecast]=useState<financialForecast.Forecast|null>(null);
 const [month,setMonth]=useState(""),[staff,setStaff]=useState<staffFinance.StaffReport|null>(null);
 const [statementDay,setStatementDay]=useState(""),[method,setMethod]=useState<tenderLinks.Scope["method"]>("POS");
 const [links,setLinks]=useState<Awaited<ReturnType<typeof tenderLinks.readTenderLinks>>|null>(null);
 const [review,setReview]=useState<Awaited<ReturnType<typeof recoveryReview.readReviewQueue>>|null>(null);
 const [earnings,setEarnings]=useState<{staffId:string;page:Awaited<ReturnType<typeof staffFinance.readEarnings>>}|null>(null);
 const [inspection,setInspection]=useState<recoveryReview.ReviewEvidence|null>(null);
 const btn=(label:string,action:()=>Promise<void>)=><button type="button" disabled={busy} onClick={()=>void run(action)}>{label}</button>;
 async function loadLinks(more=false){
  const previous=more?links:null;setLinks(null);
  const next=await tenderLinks.readTenderLinks(api,businessId,{day:statementDay,method},previous?.nextCursor??undefined);
  const seen=new Set(previous?.items.map(v=>v.id)??[]);
  setLinks({...next,items:[...(previous?.items??[]),...next.items.filter(v=>!seen.has(v.id))]});
 }
 async function loadReview(more=false){
  const previous=more?review:null;setReview(null);setInspection(null);
  const next=await recoveryReview.readReviewQueue(api,businessId,previous?.nextCursor??undefined);
  const seen=new Set(previous?.items.map(v=>v.id)??[]);
  setReview({...next,items:[...(previous?.items??[]),...next.items.filter(v=>!seen.has(v.id))]});
 }
 return <div className="finance-grid">
  <section><h3>Son 30 günlük gelir</h3><p>Kayıtlı finans hareketleri; banka bakiyesi veya işletme kârı değildir.</p>
   {btn("Gelir özetini yükle",async()=>{setSummary(null);setSummary(await financialReconciliation.readRevenueSummary(api,businessId));})}
   {summary&&<><p>{summary.start} – {summary.endExclusive} (bitiş hariç) · {summary.timezone}</p>
    {!summary.fullHistoryPossible&&<p>İşletme geçmişi 30 günü kapsamıyor.</p>}{!summary.totals.length&&<p>Finans kaydı yok.</p>}
    {summary.totals.map(t=><dl key={t.currency}><dt>Brüt tahsilat</dt><dd>{money(t.grossRevenueMinor,t.currency)}</dd><dt>İadeler</dt><dd>{money(t.refundsMinor,t.currency)}</dd><dt>Komisyon</dt><dd>{money(t.commissionMinor,t.currency)}</dd><dt>Platform ücreti</dt><dd>{money(t.platformFeeMinor,t.currency)}</dd><dt>Net kayıtlı gelir</dt><dd>{money(t.netRevenueMinor,t.currency)}</dd></dl>)}
   </>}
  </section>
  <section><h3>Kasa durumu</h3>{btn("Kasa kayıtlarını yükle",async()=>{setCash(null);setCash(await financialCash.readCashDesk(api,businessId));})}
   {cash&&<><p>{cash.current?"Kasa açık":"Açık kasa yok"}</p>{cash.current&&<dl><dt>Açılış</dt><dd>{money(cash.current.openingMinor,cash.current.currency)}</dd><dt>Beklenen nakit</dt><dd>{money(cash.current.expectedClosingMinor,cash.current.currency)}</dd></dl>}
    {cash.lastClosed&&<dl><dt>Son kapanış sayımı</dt><dd>{money(cash.lastClosed.countedClosingMinor,cash.lastClosed.currency)}</dd><dt>Kasa farkı</dt><dd>{money(cash.lastClosed.closingVarianceMinor,cash.lastClosed.currency)}</dd></dl>}
    <h4>Son hareketler</h4>{cash.movements.map(m=><p key={m.id}>{m.direction==="IN"?"Giriş":"Çıkış"} · {money(m.amountMinor,(cash.current??cash.lastClosed)?.currency??cash.currency)} · {m.reason}</p>)}
   </>}
  </section>
  <section><h3>Gün sonu</h3><label>İşletme günü<input type="date" value={day} disabled={busy} onChange={e=>{setDay(e.target.value);setDaily(null);}}/></label>
   {btn("Gün sonunu yükle",async()=>{setDaily(null);setDaily(await dailyClose.readDailyClose(api,businessId,day||undefined));})}
   {daily&&<><p>{daily.day} · {daily.timezone}</p>{!daily.totals.length&&<p>Bu gün finans kaydı yok.</p>}
    {daily.totals.map(t=><article key={t.currency}><h4>{t.currency}</h4><dl><dt>Tahsilat</dt><dd>{money(t.collectedMinor,t.currency)}</dd><dt>İade</dt><dd>{money(t.refundedMinor,t.currency)}</dd><dt>Net kayıtlı gelir</dt><dd>{money(t.netMinor,t.currency)}</dd></dl>
     {t.tenders.map(v=><p key={v.method??"unknown"}>{tenderName(v.method)} · Tahsilat {money(v.collectedMinor,t.currency)} · İade {money(v.refundedMinor,t.currency)}</p>)}
     {t.staff.map(s=><p key={s.actorId??"unknown"}>{s.name??"Operatör bilinmiyor"} · {s.ticketCount} adisyon · {money(s.collectedMinor,t.currency)} tahsilat · {money(s.refundedMinor,t.currency)} iade</p>)}</article>)}
    {daily.shifts.map(s=><p key={s.id}>{s.closed?"Kapalı":"Açık"} kasa · {s.id} · Fark {money(s.closingVarianceMinor,s.currency)}</p>)}</>}
  </section>
  <section><h3>Finansal tahmin</h3><p>Geçmiş kayıt ortalamasına dayalı öngörü; garanti veya doğrulanmış nakit akışı değildir.</p>
   <label>Tahmin süresi<select value={horizon} disabled={busy} onChange={e=>{const n=Number(e.target.value) as financialForecast.ForecastHorizon;if(financialForecast.FORECAST_HORIZONS.includes(n)){setHorizon(n);setForecast(null);}}}>{financialForecast.FORECAST_HORIZONS.map(n=><option key={n} value={n}>{n} gün</option>)}</select></label>
   {btn("Tahmini hesapla",async()=>{setForecast(null);setForecast(await financialForecast.readForecast(api,businessId,horizon));})}
   {forecast&&<><p>Geçmiş: {forecast.historyStart} – {forecast.historyEndExclusive} (bitiş hariç)</p>{!forecast.forecasts.length&&<p>Yeterli kayıt yok.</p>}{forecast.forecasts.map(t=><article key={t.currency}><h4>{t.currency}</h4>{t.status==="AVAILABLE"?<dl><dt>Tahmini brüt</dt><dd>{money(t.grossRevenueMinor,t.currency)}</dd><dt>Tahmini iade</dt><dd>{money(t.refundsMinor,t.currency)}</dd><dt>Tahmini kesintiler</dt><dd>{money(t.feesMinor,t.currency)}</dd><dt>Tahmini net</dt><dd>{money(t.netRevenueMinor,t.currency)}</dd></dl>:<p>Yeterli veri yok.</p>}</article>)}</>}
  </section>
  <section><h3>Personel kazançları</h3><label>Ay<input type="month" value={month} disabled={busy} onChange={e=>{setMonth(e.target.value);setStaff(null);setEarnings(null);}}/></label>
   {btn("Personel raporunu yükle",async()=>{setStaff(null);setEarnings(null);setStaff(await staffFinance.readStaffReport(api,businessId,month||undefined));})}
   {staff&&<><p>{staff.month} · {staff.timezone}</p>{!staff.rows.length&&<p>Personel kaydı yok.</p>}{staff.rows.map(s=><article key={s.staffId}><h4>{s.name}{s.isActive?"":" (pasif)"}</h4><p>{s.completed} tamamlanan hizmet · Komisyon oranı {s.currentRate===null?"Tanımlı değil":"%"+(s.currentRate/100).toFixed(2)}</p>
    {s.totals.map(t=><p key={t.currency}>Hizmet bedeli {money(t.completedServiceMinor,t.currency)} · Tahmini komisyon {money(t.commissionPreviewMinor,t.currency)}</p>)}
    {s.posted.map(t=><p key={t.currency}>Kesin hakediş {money(t.accruedMinor,t.currency)} · Ödenen {money(t.paidMinor,t.currency)} · Ödenmemiş {money(t.unpaidMinor,t.currency)}</p>)}
    {btn("Hakediş geçmişini görüntüle",async()=>{setEarnings(null);setEarnings({staffId:s.staffId,page:await staffFinance.readEarnings(api,businessId,s.staffId)});})}
    {earnings?.staffId===s.staffId&&<>{earnings.page.items.map(e=><p key={e.id}>{e.reason} · {money(e.amountMinor,e.currency)} · {e.payment?"Ödendi · "+tenderName(e.payment.method):"Ödenmedi"}</p>)}{earnings.page.nextCursor&&btn("Daha eski hakedişler",async()=>{const prior=earnings.page;setEarnings(null);const next=await staffFinance.readEarnings(api,businessId,s.staffId,prior.nextCursor??undefined);const seen=new Set(prior.items.map(e=>e.id));setEarnings({staffId:s.staffId,page:{...next,items:[...prior.items,...next.items.filter(e=>!seen.has(e.id))]}});})}</>}
   </article>)}</>}
  </section>
  <section><h3>Banka ve POS işlem bağlantıları</h3><p>Manuel ekstre bağlantılarıdır; banka tarafından doğrulanmış işlem değildir.</p>
   <label>İşlem günü<input type="date" value={statementDay} disabled={busy} onChange={e=>{setStatementDay(e.target.value);setLinks(null);}}/></label><label>Yöntem<select value={method} disabled={busy} onChange={e=>{setMethod(e.target.value==="POS"?"POS":"BANK_TRANSFER");setLinks(null);}}><option value="POS">POS</option><option value="BANK_TRANSFER">Havale</option></select></label>
   {btn("İşlem kayıtlarını yükle",()=>loadLinks())}{links&&<>{!links.items.length&&<p>Kayıt bulunamadı.</p>}{links.items.map(e=><p key={e.id}>{e.type==="CHARGE"?"Tahsilat":"İade"} · {money(e.amountMinor,"TRY")} · {e.id} · {e.linkStatus==="MANUALLY_LINKED"?"Manuel bağlantı":e.linkStatus==="REVIEW_REQUIRED"?"İnceleme gerekli":"Bağlantı yok"}</p>)}{links.nextCursor&&btn("Daha eski işlemler",()=>loadLinks(true))}</>}
  </section>
  <section><h3>Bekleyen finansal işlemler</h3><p>Yönetici incelemesi; finans ve üye yönetimi yetkileri gerektirir. Bu ekran yalnızca okur.</p>
   {btn("Bekleyen işlemleri yükle",()=>loadReview())}
   {review&&<>{!review.items.length&&<p>Bekleyen işlem yok.</p>}{review.items.map(r=><article key={r.id}><p>{r.kind} · {r.status==="PREPARED"?"Gönderilmedi":"Gönderilmiş olabilir"} · {r.id} · Operatör {r.actorId}</p>{r.status==="DISPATCHED"&&btn("İç kayıt kanıtını incele",async()=>{setInspection(null);setInspection(await recoveryReview.inspectRecoveryEvidence(api,businessId,r));})}{inspection?.id===r.id&&<p>{inspection.status==="RECORDED"?"İç kayıt bulundu: "+inspection.resultId:"Kesin kanıt yok; kilit korunuyor."} · Banka doğrulaması değildir.</p>}</article>)}{review.nextCursor&&btn("Daha eski bekleyen işlemler",()=>loadReview(true))}</>}
  </section>
 </div>;
}
