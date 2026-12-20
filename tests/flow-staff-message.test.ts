import {beforeEach,expect,it,vi} from "vitest";
import {staffMessageFormAction} from "@/app/admin/meddelanden/actions";
import {randomUUID} from "node:crypto";
const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/lib/auth",()=>({getCurrentUser:async()=>({organizationId:"org",personId:"p",id:"u"}),requirePermission:async()=>({organizationId:"org",id:"u"})}));
vi.mock("@/lib/supabase/server",()=>({createServerSupabaseClient:async()=>({rpc})}));
vi.mock("next/cache",()=>({revalidatePath:()=>{}}));
const receipt={batchId:"b",recipientCount:1,channel:"IN_APP",createdAt:"2026-12-20T08:00:00Z"};
const snapshot="a".repeat(64);
beforeEach(()=>{
 rpc.mockReset().mockImplementation(async (name: string) => {
   if (name==="preview_current_staff_message") return {data:{recipientCount:1,snapshot,recipients:[],recipientPage:1}};
   if (name==="send_current_staff_message") return {data:receipt};
   throw Error("unexpected call");
 });
});
const form=(data:Record<string,string>)=>{const f=new FormData();for(const [k,v] of Object.entries(data))f.set(k,v);return f};
const staff=(body:string,intent="preview")=>form({intent,operationId:randomUUID(),snapshot,confirm:"yes",propertyId:"p1",subject:"Service",body});
const idle={status:"idle" as const};
it("F69 empty template field and named placeholder are blocked",async()=>{
 expect((await staffMessageFormAction(idle,staff("Start {{datum}}"))).status).toBe("error");
 expect((await staffMessageFormAction(idle,staff("Start {{}}"))).status).toBe("error");
 for(const body of ["{{datum","Start }}","Tid {{}} och plats {{adress}}"]){
   expect((await staffMessageFormAction(idle,staff(body))).status).toBe("error");
 }
 expect(rpc).not.toHaveBeenCalled();
});
it("F74 changed body is blocked for pagination and sending command",async()=>{
 const preview=await staffMessageFormAction(idle,staff("Start 10.00"));
 expect(rpc).toHaveBeenCalledWith("preview_current_staff_message",expect.objectContaining({p_subject:"Service",p_body:"Start 10.00",p_building_id:null}));
 const changed=staff("Start 12.00","send");
 changed.set("recipientPage","1");expect((await staffMessageFormAction(preview,changed)).status).toBe("error");
 changed.delete("recipientPage");
 expect((await staffMessageFormAction(preview,changed)).status).toBe("error");
 expect((await staffMessageFormAction(preview,staff("Start 10.00","send"))).status).toBe("success");
 expect(rpc).toHaveBeenLastCalledWith("send_current_staff_message",expect.objectContaining({p_body:"Start 10.00",p_snapshot:snapshot}));
});
