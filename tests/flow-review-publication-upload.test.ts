import {describe,it,expect} from "vitest";
import {listingPublicationBlockers} from "@/lib/listing-publication";
import {settleWithConcurrency} from "@/lib/settle-with-concurrency";
describe("publication preflight",()=>{
 const now=Date.parse("2026-12-01T22:00:00Z");
 it("uses Stockholm end of day, not the browser time zone",()=>{expect(listingPublicationBlockers({deadline:"2026-12-01",category:"RENTAL"},now)).toEqual([]);expect(listingPublicationBlockers({deadline:"2026-12-01",category:"RENTAL"},now+3600000)).toHaveLength(1);});
 it.each(["RESERVED","CONTRACT_SENT","SOLD","RENOVATING","BLOCKED","NOT_RENTABLE","ARCHIVED"])("blocks catalog-ineligible unit state %s",unitStatus=>{expect(listingPublicationBlockers({deadline:"",category:"RENTAL",unitStatus},now)).toHaveLength(1);});
 it("does not categorically block future available rented units",()=>{expect(listingPublicationBlockers({deadline:"",category:"COMMERCIAL",unitStatus:"RENTED"},now)).toEqual([]);});
 it("blocks malformed date and unsupported category",()=>{expect(listingPublicationBlockers({deadline:"2026-02-31",category:"SALE"},now)).toHaveLength(2);});
});
it("caps concurrent uploads at three, keeps original order and retains failures",async()=>{
 let active=0,peak=0;const items=Array.from({length:12},(_,i)=>i);
 const result=await settleWithConcurrency(items,3,async i=>{active++;peak=Math.max(peak,active);await new Promise(resolve=>setTimeout(resolve,1+(i%3)));active--;if(i===4)throw Error("network");return i;});
 expect(peak).toBe(3);expect(result[4].status).toBe("rejected");expect(result[11]).toEqual({status:"fulfilled",value:11});expect(result).toHaveLength(12);
});
