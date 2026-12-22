import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Messages from "@/app/(portal)/mina-sidor/meddelanden/page";
import Documents from "@/app/(portal)/mina-sidor/dokument/page";
import { updateInterest } from "@/app/admin/intresseanmalningar/actions";
import { PortalNav } from "@/app/(portal)/mina-sidor/PortalNav";

const mocks = vi.hoisted(() => ({ inbox:vi.fn(), docs:vi.fn(), db:vi.fn(), refresh:vi.fn() }));
vi.mock("next/navigation",()=>({usePathname:()=>"/mina-sidor",redirect:(url:string)=>{throw Error(url);}}));
vi.mock("next/cache",()=>({revalidatePath:mocks.refresh}));
vi.mock("@/lib/auth",()=>({getCurrentUser:async()=>({personId:"person",organizationId:"org",permissions:["applications:*"]})}));
vi.mock("@/lib/supabase/server",()=>({createServerSupabaseClient:async()=>({from:mocks.db})}));
vi.mock("@/lib/branding",()=>({getBranding:()=>({brandName:"Test"})}));
vi.mock("@/components/QueryForm",()=>({QueryForm:"form"}));
vi.mock("@/lib/repositories/portal-inbox",async original=>({
  ...await original<typeof import("@/lib/repositories/portal-inbox")>(),
  getMyInboxUnreadCounts:async()=>({messages:0, notifications:1}), listMyInboxPage:mocks.inbox,
}));
vi.mock("@/lib/repositories/portal-document-catalog",()=>({
  documentTypeLabels:{OTHER:"Övrigt"},listMyDocumentPage:mocks.docs,
}));

beforeEach(()=>{
  vi.stubGlobal("React",React);
  vi.resetAllMocks();
  mocks.inbox.mockResolvedValue({items:[],total:0});
});
afterEach(()=>vi.unstubAllGlobals());

it("K59 prefers the only unread tab and respects an explicit override", async()=>{
  const html=renderToStaticMarkup(await Messages({searchParams:Promise.resolve({})}));
  expect(html).toContain("Notiser (1 olästa)");
  expect(mocks.inbox.mock.calls[0][0]).toBe("notification");
  await Messages({searchParams:Promise.resolve({typ:"meddelanden"})});
  expect(mocks.inbox.mock.calls[1][0]).toBe("message");
});
it("K58 K88 correct invalid pages while preserving the original filters", async()=>{
  mocks.inbox.mockResolvedValue({items:[],total:50});
  await expect(Messages({searchParams:Promise.resolve({typ:"notiser",olasta:"1",sida:"2",q:"tak"})})).rejects.toThrow("/mina-sidor/meddelanden?typ=notiser&olasta=1&q=tak&sida=1");
  mocks.docs.mockResolvedValue({items:[],total:1});
  await expect(Documents({searchParams:Promise.resolve({typ:"OTHER",sida:"2",q:"tak"})})).rejects.toThrow("/mina-sidor/dokument?typ=OTHER&q=tak&sida=1");
});
it("K71 returns a versioned conflict without overwriting the newer note or redirecting", async()=>{
  const latest={status:"CONTACTED",note:"Ny",updatedAt:"2026-01-02T00:00:00Z"};
  const query={eq:vi.fn().mockReturnThis(),select:vi.fn().mockReturnThis(),update:vi.fn().mockReturnThis(),
    maybeSingle:vi.fn().mockResolvedValueOnce({data:null}).mockResolvedValueOnce({data:latest})};
  mocks.db.mockReturnValue(query);
  const form=new FormData();
  const version="2026-01-01T00:00:00Z";
  for(const [key,value] of Object.entries({id:"18ca7b21-7d81-46ef-a313-df1c526ad04a",version,status:"NEW",note:"Mitt utkast"})) form.set(key,value);
  expect(await updateInterest(form)).toEqual({result:"conflict",latest});
  expect(query.eq).toHaveBeenCalledWith("updatedAt",version);
  expect(query.eq).toHaveBeenCalledWith("organizationId","org");
  expect(query.update).toHaveBeenCalledTimes(1);
  expect(mocks.refresh).not.toHaveBeenCalled();
});
it("K20 K38 keep prior and upcoming tenants' contracts accessible",()=>{
  for(const [flag,title] of [["former","Boendehistorik"],["upcoming","Inför inflyttning"]]){
    const html=renderToStaticMarkup(React.createElement(PortalNav,{isTenant:false,[flag]:true}));
    expect(html).toContain(title);
    expect(html).toContain("/mina-sidor/dokument");
    expect(html).not.toContain("/mina-sidor/boende");
  }
});
