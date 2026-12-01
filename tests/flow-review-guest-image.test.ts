import {describe,it,expect,vi} from "vitest";
import sharp from "sharp";
vi.mock("server-only",()=>({}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:()=>{throw Error("Unexpected database access");}}));
import {readGuestImageInputs,normalizeGuestImages} from "@/lib/repositories/guest-maintenance-images";
describe("guest maintenance image admission",()=>{
 it("rejects oversized or excessive files before any database call",async()=>{const f=new FormData();f.append("guestImages",new File([new Uint8Array(3*1024*1024+1)],"photo.png",{type:"image/png"}));await expect(readGuestImageInputs(f)).rejects.toThrow("högst");const g=new FormData();for(let i=0;i<4;i++)g.append("guestImages",new File(["x"],"photo.png",{type:"image/png"}));await expect(readGuestImageInputs(g)).rejects.toThrow("högst");});
 it("rejects disguised content and emits only static JPEG images",async()=>{const f=new FormData();f.append("guestImages",new File(["not an image"],"bad.png",{type:"image/png"}));await expect(normalizeGuestImages(await readGuestImageInputs(f))).rejects.toThrow();const valid=new FormData();const bytes=await sharp({create:{width:24,height:24,channels:3,background:"red"}}).png().toBuffer();valid.append("guestImages",new File([new Uint8Array(bytes)],"photo.png",{type:"image/png"}));const result=await normalizeGuestImages(await readGuestImageInputs(valid));expect(result).toHaveLength(1);expect(result[0].name).toBe("photo.jpg");expect((await sharp(result[0].bytes).metadata()).format).toBe("jpeg");});
});
