import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { sendCustomerNotice, sendPropertyNotice } from "@/lib/services/property-notice";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));


const contacts = ["a","b","c"].map(id => ({
  id, name:id, source:id === "b" ? "billing" : "contract", email:id+"@example.org",
}));
const transport = vi.fn();
const submit = (fresh=contacts, ids=["a","b"], confirmed=true) => {
  const form = new FormData();
  for (const id of ids) form.append("recipient",id);
  form.set("subject","Vattenavbrott");
  form.set("body","Vattnet är avstängt i morgon.");
  if (confirmed) form.set("operational","yes");
  return sendPropertyNotice("org","actor","property",contacts,fresh,form);
};
beforeEach(() => {
  vi.stubEnv("VERCEL_ENV","production");
  vi.stubEnv("RESEND_API_KEY","fake");
  vi.stubEnv("EMAIL_FROM","FaddeBo <info@faddebo.se>");
  vi.stubGlobal("fetch",transport);
  transport.mockResolvedValue({ok:true,json:async()=>({data:[{id:crypto.randomUUID()},{id:crypto.randomUUID()}]})});
});
afterEach(() => {vi.unstubAllEnvs();vi.unstubAllGlobals();vi.clearAllMocks();});

it("sends individual copies only to reviewed selections with stable retry keys",async()=>{
  expect(await submit()).toContain("2 separata");
  await submit(contacts,["b","a","a"]);
  const [first,second] = transport.mock.calls.map(call=>call[1]);
  expect(JSON.parse(first.body).map((m:{to:string[]})=>m.to)).toEqual([["a@example.org"],["b@example.org"]]);
  expect(first.headers["Idempotency-Key"]).toBe(second.headers["Idempotency-Key"]);
});
it("blocks stale membership, changed addresses, changed source, forged IDs and missing confirmation",async()=>{
  await submit(contacts.slice(1));
  await submit([{...contacts[0],email:"new@example.org"},contacts[1]]);
  await submit([{...contacts[0],source:"billing"},contacts[1]]);
  await submit(contacts,["a","foreign"]);
  await submit(contacts,["a"],false);
  await submit(contacts,[]);
  expect(transport).not.toHaveBeenCalled();
});
it("does not deliver outside production",async()=>{
  vi.stubEnv("VERCEL_ENV","preview");
  await submit();
  expect(transport).not.toHaveBeenCalled();
});
it("does not claim success or retry on incomplete receipts",async()=>{
  transport.mockResolvedValueOnce({ok:true,json:async()=>({data:[]})});
  expect(await submit()).toContain("inte bekräftas");
  expect(transport).toHaveBeenCalledTimes(1);
});

it("sends a billing-only contact the reviewed Swedish text from FaddeBo without exposing other addresses", async () => {
  transport.mockResolvedValueOnce({ok:true,json:async()=>({data:[{id:crypto.randomUUID()}]})});
  expect(await submit(contacts,["b"])).toContain("ett mejl");
  const [url, options] = transport.mock.calls[0];
  expect(url).toBe("https://api.resend.com/emails/batch");
  expect(JSON.parse(options.body)).toEqual([{
    from:"FaddeBo <info@faddebo.se>", to:["b@example.org"],
    subject:"Vattenavbrott", text:"Vattnet är avstängt i morgon.",
  }]);
});
it("fails closed when a selected contact loses their email address", async () => {
  await submit([{...contacts[1],email:""}],["b"]);
  expect(transport).not.toHaveBeenCalled();
});

it("binds a direct message to the person card even if another recipient is submitted",async()=>{
  const form=new FormData();
  form.set("subject","Svar på din fråga");
  form.set("body","Hej!\nVi återkommer i morgon.");
  form.set("recipient","c");
  const person=contacts[1];
  const send=(current:typeof person|null)=>sendCustomerNotice("org","actor",person,current,form);
  await send(person);
  form.set("confirm","yes");
  await send(null);
  await send(contacts[2]);
  await send({...person,email:"changed@example.org"});
  expect(transport).not.toHaveBeenCalled();
  transport.mockResolvedValueOnce({ok:true,json:async()=>({data:[{id:crypto.randomUUID()}]})});
  expect(await send(person)).toContain("ett mejl");
  expect(JSON.parse(transport.mock.calls[0][1].body)).toEqual([{
    from:"FaddeBo <info@faddebo.se>",to:[person.email],subject:form.get("subject"),text:form.get("body"),
  }]);
});

it.each(["direct","group"])("includes the editable signature once in %s mail",async(mode)=>{
  const form=new FormData();
  form.set("subject","Information");
  form.set("body","Hej!");
  form.set("confirm","yes");
  form.set("operational","yes");
  form.set("recipient","b");
  const person=contacts[1];
  const send=()=>mode==="direct" ? sendCustomerNotice("org","actor",person,person,form)
    : sendPropertyNotice("org","actor","property",contacts,contacts,form);
  transport.mockResolvedValue({ok:true,json:async()=>({data:[{id:crypto.randomUUID()}]})});
  for (const signature of ["Hälsningar,\nTeamet på FaddeBo","Med vänlig hälsning\nAnna",""]) {
    form.set("signature",signature);
    await send();
    const expected=signature ? "Hej!\n\n"+signature : "Hej!";
    expect(JSON.parse(transport.mock.calls.at(-1)![1].body)[0].text).toBe(expected);
  }
  form.set("body"," ");
  form.set("signature","Anna");
  await send();
  expect(transport).toHaveBeenCalledTimes(3);
});

it("prefills external mail and avoids a second copy of an existing signature",async()=>{
  const {customerMailHref,signedMessage,DEFAULT_SIGNATURE}=await import("@/lib/mail-signature");
  const url=new URL(customerMailHref("example+test@example.org"));
  expect(url.searchParams.get("body")).toBe("\r\n\r\nHälsningar,\r\nTeamet på FaddeBo");
  const form=new FormData();
  form.set("signature",DEFAULT_SIGNATURE);
  form.set("body","Hej!\n\n"+DEFAULT_SIGNATURE);
  expect(signedMessage(form)).toBe(form.get("body"));
});
