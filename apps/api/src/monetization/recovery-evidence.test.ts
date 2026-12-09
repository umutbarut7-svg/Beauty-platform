import {describe,expect,it,vi} from "vitest";
import {recoveryEvidence} from "./recovery-evidence.js";
const at=new Date("2026-12-09T10:00:00Z"),createdAt=new Date("2026-12-09T11:00:00Z");
const base={id:"op",businessId:"a",actorId:"actor",requestId:"req",domain:"SALES",createdAt:at};
function fixture(){return {financialLedgerEntry:{findFirst:vi.fn()},cashShift:{findFirst:vi.fn()},cashDrawerMovement:{findFirst:vi.fn()},$queryRawUnsafe:vi.fn()};}
describe("positive recovery evidence",()=>{
 it("matches an exact tenant collection key, not just an equal total",async()=>{
  const db=fixture(),row={...base,command:{kind:"collection",saleId:"ticket",retail:true,method:"POS",amountMinor:"250"}};
  db.financialLedgerEntry.findFirst.mockResolvedValue({id:"charge",createdAt,actorId:"actor",currency:"TRY",type:"CHARGE",sourceId:"ticket",sourceType:"RETAIL_TICKET",tenderMethod:"POS",amountMinor:250n,cashShiftId:null});
  await expect(recoveryEvidence(db as never,row)).resolves.toEqual({status:"RECORDED",resultId:"charge"});
  expect(db.financialLedgerEntry.findFirst).toHaveBeenCalledWith({where:{businessId:"a",idempotencyKey:"retail-installment:ticket:sales-op"}});
  db.financialLedgerEntry.findFirst.mockResolvedValueOnce(null);
  await expect(recoveryEvidence(db as never,row)).resolves.toEqual({status:"NOT_FOUND",resultId:null});
 });
 it("rejects an otherwise identical receipt from a different actor",async()=>{
  const db=fixture(),row={...base,command:{kind:"collection",saleId:"ticket",retail:true,method:"POS",amountMinor:"250"}};
  db.financialLedgerEntry.findFirst.mockResolvedValue({id:"charge",createdAt,actorId:"other",currency:"TRY",type:"CHARGE",sourceId:"ticket",sourceType:"RETAIL_TICKET",tenderMethod:"POS",amountMinor:250n,cashShiftId:null});
  await expect(recoveryEvidence(db as never,row)).resolves.toEqual({status:"MISMATCH",resultId:null});
 });
 it("rejects stale cash closing evidence and mismatched count",async()=>{
  const db=fixture(),row={...base,domain:"CASH",command:{kind:"close",shiftId:"shift",countedMinor:"200",varianceReason:"sayım"}};
  const shift={id:"shift",closedAt:createdAt,closedById:"actor",currency:"TRY",countedClosingMinor:200n,expectedClosingMinor:190n,closingVarianceMinor:10n,closingVarianceReason:"sayım"};
  db.cashShift.findFirst.mockResolvedValueOnce(shift).mockResolvedValueOnce({...shift,closedAt:new Date("2026-12-08T10:00:00Z")}).mockResolvedValueOnce({...shift,countedClosingMinor:201n});
  await expect(recoveryEvidence(db as never,row)).resolves.toMatchObject({status:"RECORDED",resultId:"shift"});
  await expect(recoveryEvidence(db as never,row)).resolves.toMatchObject({status:"MISMATCH"});
  await expect(recoveryEvidence(db as never,row)).resolves.toMatchObject({status:"MISMATCH"});
 });
 it("requires actual linked cash drawer evidence for staff payment",async()=>{
  const db=fixture(),row={...base,command:{kind:"staff-payment",staffId:"staff",earningId:"earning",amountMinor:"250",method:"CASH",reference:"REF"}};
  db.$queryRawUnsafe.mockResolvedValue([{id:"earning",createdAt,currency:"TRY",amountMinor:250n,method:"CASH",reference:"REF",actorId:"actor",drawerId:"drawer"}]);
  db.cashDrawerMovement.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({actorId:"actor",currency:"TRY",direction:"OUT",amountMinor:250n,requestId:"staff-payment:earning",reason:"Personel ödemesi · earning"});
  await expect(recoveryEvidence(db as never,row)).resolves.toMatchObject({status:"MISMATCH"});
  await expect(recoveryEvidence(db as never,row)).resolves.toMatchObject({status:"RECORDED",resultId:"earning"});
 });
});
