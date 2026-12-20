import { beforeEach, expect, it, vi } from "vitest";
import { updateProfileAction } from "@/app/(portal)/mina-sidor/profil/actions";
import { updateNotificationPreference } from "@/app/(portal)/mina-sidor/profil/notifications-actions";

const { rpc, revalidate } = vi.hoisted(() => ({ rpc: vi.fn(), revalidate: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => ({ personId: "owner", organizationId: "org" }) }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: async () => ({ rpc }) }));
vi.mock("next/cache", () => ({ revalidatePath: revalidate }));

const initial = { firstName: "Ada", lastName: "Test", address: "", city: "Teststad", postalCode: "", phone: "123" };
const idle = { status: "idle" as const };
function form() {
  const data = new FormData();
  for (const [k,v] of Object.entries(initial)) data.set(k,v);
  data.set("original",JSON.stringify(initial));
  data.set("phone"," 456 ");
  data.set("personId","different");
  return data;
}
beforeEach(() => vi.resetAllMocks());

it("F70 sends only changed contact fields with the original snapshot under the current identity",async()=>{
  rpc.mockResolvedValue({data:{profile:{...initial,phone:"456"},conflict:false}});
  expect(await updateProfileAction(idle,form())).toMatchObject({status:"success",profile:{phone:"456"}});
  expect(rpc).toHaveBeenCalledWith("update_my_contact_profile",{
    p_person_id:"owner",p_expected:initial,p_changes:{phone:"456"},
  });
});
it("F70 names fields changed in another tab without overwriting them",async()=>{
  rpc.mockResolvedValue({data:{profile:{...initial,city:"Nystad"},conflict:true,changed:["city"]}});
  expect(await updateProfileAction(idle,form())).toMatchObject({status:"error",conflict:true,message:expect.stringMatching(/ort/),profile:{city:"Nystad"}});
  expect(revalidate).not.toHaveBeenCalled();
});
it("F71 does not report a successful save on transactional failure",async()=>{
  rpc.mockResolvedValue({error:{code:"23514"}});
  expect(await updateProfileAction(idle,form())).toMatchObject({status:"error"});
  expect(revalidate).not.toHaveBeenCalled();
});
it("F73 requires the initial value and surfaces stale writes",async()=>{
  const data = new FormData();
  data.set("optionalNotificationsEnabled","true");
  expect(await updateNotificationPreference(idle,data)).toMatchObject({status:"error"});
  expect(rpc).not.toHaveBeenCalled();
  data.set("expectedEnabled","true");
  rpc.mockResolvedValue({error:{code:"PT409"}});
  expect(await updateNotificationPreference(idle,data)).toMatchObject({status:"error",message:expect.stringMatching(/ändrats/)});
  expect(revalidate).not.toHaveBeenCalled();
});
