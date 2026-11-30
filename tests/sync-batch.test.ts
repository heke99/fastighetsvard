import { describe,it,expect } from "vitest";
import { summarizeSyncBatch } from "@/lib/api/sync-batch";
describe("sync batch results",()=>{
 it("reports completed rows",()=>expect(summarizeSyncBatch([{external_id:"a",result:"created"}])).toMatchObject({status:200,retryable:false,body:{data:{succeeded:1,failed:0,review:0}}}));
 it("distinguishes reviews from successful rows",()=>expect(summarizeSyncBatch([{external_id:"a",result:"review"}])).toMatchObject({status:207,retryable:false,body:{data:{succeeded:0,review:1}}}));
 it("keeps partial failures retryable",()=>expect(summarizeSyncBatch([{external_id:"a",result:"created"},{external_id:"b",result:"error"}])).toMatchObject({status:207,retryable:true,body:{data:{failed:1,succeeded:1}}}));
 it("reports total failure",()=>expect(summarizeSyncBatch([{external_id:"a",result:"error"}])).toMatchObject({status:503,retryable:true}));
});

it("FAD-200: identifies rows across external systems and exposes retryability in the response",()=>{
 const rows=[{external_id:"same",external_system:"a",result:"review"},{external_id:"same",external_system:"b",result:"error"}];
 expect(summarizeSyncBatch(rows)).toMatchObject({status:207,retryable:true,body:{data:{results:rows,retryable:true}}});
 expect(summarizeSyncBatch([rows[0]])).toMatchObject({body:{data:{retryable:false}}});
});
