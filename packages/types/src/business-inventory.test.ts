import {describe,expect,it,vi} from "vitest";
import {parseProduct,readMovements,readProducts} from "./business-inventory.js";
import {readCustomerNotes} from "./business-customers.js";
const product={id:"p",businessId:"a",sku:"SKU",name:"Şampuan",brand:null,description:null,price:"125.50",currency:"TRY",unit:"ML",stockQuantity:"1.125",lowStockThreshold:"2",isActive:true,isPublic:false,revision:2};
const movement={id:"m",businessId:"a",productId:"p",direction:"OUT",quantity:"0.125",quantityAfter:"1.125",reason:"Hizmet",createdAt:"2026-12-09T10:00:00Z"};
describe("shared scoped inventory and CRM notes",()=>{
 it("retains exact decimal stock and rejects foreign products",()=>{
  expect(parseProduct(product,"a").stockQuantity).toBe("1.125");
  expect(()=>parseProduct(product,"b")).toThrow("scope");
  expect(()=>parseProduct({...product,stockQuantity:1.125},"a")).toThrow();
 });
 it("rejects repeated or malformed product cursors",async()=>{
  const request=vi.fn().mockResolvedValue({items:[product],nextCursor:"p"});
  await expect(readProducts({request},"a")).rejects.toThrow("cursor");
  await expect(readProducts({request},"a","../b")).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(1);
 });
 it("checks tenant and product identity for every stock movement",async()=>{
  const request=vi.fn().mockResolvedValueOnce({items:[movement],nextCursor:null}).mockResolvedValueOnce({items:[{...movement,productId:"other"}],nextCursor:null});
  await expect(readMovements({request},"a","p")).resolves.toMatchObject({items:[{quantity:"0.125"}]});
  await expect(readMovements({request},"a","p")).rejects.toThrow("scope");
  expect(request.mock.calls[0]).toEqual(["/businesses/a/products/p/movements/page"]);
 });
 it("rejects foreign customer notes",async()=>{
  const n={id:"n",businessId:"a",customerId:"c",content:"Not",createdAt:movement.createdAt};
  const request=vi.fn().mockResolvedValueOnce([n]).mockResolvedValueOnce([{...n,customerId:"other"}]);
  await expect(readCustomerNotes({request},"a","c")).resolves.toMatchObject([{id:"n"}]);
  await expect(readCustomerNotes({request},"a","c")).rejects.toThrow("scope");
 });
});
