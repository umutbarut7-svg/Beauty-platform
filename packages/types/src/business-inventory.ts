import type { MvpApiClient } from "./mvp-client.js";
import type { CatalogProduct, StockMovement } from "./mvp-inventory.js";
import { object, resourceId, currencyCode } from "./finance/financial-cash.js";
type Api=Pick<MvpApiClient,"request">;
const decimal=(v:unknown):string=>{
 if(typeof v!=="string"||!/^\d{1,16}(?:\.\d{1,3})?$/.test(v))throw new Error("Invalid inventory decimal");
 return v;
};
const text=(v:unknown,max:number):string=>{if(typeof v!=="string"||v.length>max)throw new Error("Invalid inventory text");return v;};
const optional=(v:unknown,max:number)=>v===null?null:text(v,max);
const base=(businessId:string)=>{
 if(!resourceId(businessId))throw new Error("Invalid inventory scope");
 return "/businesses/"+businessId+"/products";
};
function page<T extends {id:string}>(input:unknown,after:string|undefined,parse:(v:unknown)=>T){
 const r=object(input);
 if(!Array.isArray(r.items)||r.items.length>50||!(r.nextCursor===null||resourceId(r.nextCursor)))throw new Error("Invalid inventory page");
 const items=r.items.map(parse);
 if(items.some(v=>v.id===after)||new Set(items.map(v=>v.id)).size!==items.length||
    (r.nextCursor!==null&&(items.length!==50||items.at(-1)?.id!==r.nextCursor)))throw new Error("Invalid inventory cursor");
 return {items,nextCursor:r.nextCursor};
}
export function parseProduct(input:unknown,businessId:string):CatalogProduct{
 const p=object(input);
 if(p.businessId!==businessId||!resourceId(p.id)||!(p.unit==="UNIT"||p.unit==="ML"||p.unit==="G")||
    typeof p.isActive!=="boolean"||typeof p.isPublic!=="boolean"||typeof p.revision!=="number"||!Number.isSafeInteger(p.revision)||p.revision<0)
   throw new Error("Inventory scope mismatch");
 return {id:p.id,sku:text(p.sku,64),name:text(p.name,120),brand:optional(p.brand,120),description:optional(p.description,2000),
    price:decimal(p.price),currency:currencyCode(p.currency),unit:p.unit,stockQuantity:decimal(p.stockQuantity),lowStockThreshold:decimal(p.lowStockThreshold),
    isActive:p.isActive,isPublic:p.isPublic,revision:p.revision};
}
export async function readProducts(api:Api,businessId:string,after?:string){
 if(after!==undefined&&!resourceId(after))throw new Error("Invalid inventory cursor");
 return page(await api.request<unknown>(base(businessId)+(after?"?after="+after:"")),after,v=>parseProduct(v,businessId));
}
export function parseMovement(input:unknown,businessId:string,productId:string):StockMovement{
 const r=object(input);
 if(r.businessId!==businessId||r.productId!==productId||!resourceId(r.id)||(r.direction!=="IN"&&r.direction!=="OUT")||
    typeof r.createdAt!=="string"||!Number.isFinite(Date.parse(r.createdAt)))throw new Error("Movement scope mismatch");
 return {id:r.id,direction:r.direction,quantity:decimal(r.quantity),quantityAfter:decimal(r.quantityAfter),reason:text(r.reason,200),createdAt:r.createdAt,
    ...(resourceId(r.appointmentId)&&typeof r.serviceName==="string"?{appointmentId:r.appointmentId,serviceName:text(r.serviceName,500)}:{})};
}
export async function readMovements(api:Api,businessId:string,productId:string,after?:string){
 if(!resourceId(productId)||(after!==undefined&&!resourceId(after)))throw new Error("Invalid movement scope");
 return page(await api.request<unknown>(base(businessId)+"/"+productId+"/movements/page"+(after?"?after="+after:"")),after,v=>parseMovement(v,businessId,productId));
}

export type ProductEdit={name:string;price:string;lowStockThreshold:string;isPublic:boolean;isActive:boolean};
export async function editProduct(api:Api,businessId:string,product:CatalogProduct,draft:ProductEdit){
 const path=base(businessId);
 const name=draft.name.trim(),price=draft.price.trim().replace(",","."),lowStockThreshold=draft.lowStockThreshold.trim().replace(",",".");
 if(!resourceId(product.id)||!Number.isInteger(product.revision)||product.revision<0||product.revision>2147483646||
    !name||name.length>120||!/^\d{1,10}(?:\.\d{1,2})?$/.test(price)||
    !/^(?:0|[1-9]\d{0,11})(?:\.\d{1,3})?$/.test(lowStockThreshold)||
    (product.unit==="UNIT"&&/\.\d*[1-9]/.test(lowStockThreshold))||
    typeof draft.isPublic!=="boolean"||typeof draft.isActive!=="boolean")throw new Error("Invalid product edit");
 const r=object(await api.request<unknown>(path+"/"+product.id,"PATCH",{expectedRevision:product.revision,name,price,lowStockThreshold,isPublic:draft.isPublic,isActive:draft.isActive}));
 if(r.id!==product.id)throw new Error("Product edit receipt mismatch");
 return {id:product.id};
}
