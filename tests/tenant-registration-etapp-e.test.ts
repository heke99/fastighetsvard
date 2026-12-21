import { it, vi, expect, beforeEach } from "vitest";
import { parseImportSource, importErrorCsv, mapImportSource } from "@/lib/tenant-csv-ui";
import { registerExistingTenantAction } from "@/app/admin/actions";
const stub=vi.hoisted(()=>({register:vi.fn(),invite:vi.fn()}));
vi.mock("@/lib/auth",()=>({requirePermission:async()=>({organizationId:"org",id:"id"}),AuthError:class AuthError extends Error{}}));
vi.mock("next/cache",()=>({revalidatePath:()=>{}}));
vi.mock("@/lib/services/tenants",()=>({registerExistingTenant:stub.register,createInvitation:stub.invite}));
beforeEach(()=>{
 vi.clearAllMocks();
 stub.register.mockResolvedValue({contract:{contractNumber:"test"},person:{id:"p",firstName:"Test",lastName:"Exempel",email:null},personCreated:false});
});
function form(extra:Record<string,string>={}){
 const data=new FormData();
 for(const [k,v] of Object.entries({unitId:"old",firstName:"Test",lastName:"Exempel",contractStartDate:"2026-01-01",rent:"5000",sendInvitation:"1",...extra}))data.set(k,v);
 return data;
}

it("F39 does not attach or email an unconfirmed address to a matched person",async()=>{
 const result=await registerExistingTenantAction({status:"idle"},form({email:"sample@example.invalid",personalNumber:"000000000000"}));
 expect(stub.register.mock.calls[0][1].email).toBe("sample@example.invalid");
 expect(stub.invite).not.toHaveBeenCalled();
 expect(result.status).toBe("success");
 expect(result.message).toContain("saknar e-post");
 expect(result.data?.registeredTenantId).toBe("p");
});
it("F39 explains empty invitation and already active accounts",async()=>{
 const result=await registerExistingTenantAction({status:"idle"},form({email:""}));
 expect(result.message).toMatch(/Inbjudan skickades inte/);
 stub.register.mockResolvedValueOnce({contract:{contractNumber:"test"},person:{id:"p",email:"a@example.invalid"},hasAccount:true});
 expect((await registerExistingTenantAction({status:"idle"},form({email:"a@example.invalid"}))).message).toContain("redan har ett konto");
 expect(stub.invite).not.toHaveBeenCalled();
});
it("F39 keeps the registered contract on failed email delivery and directs retries to the person",async()=>{
 stub.register.mockResolvedValueOnce({contract:{contractNumber:"test"},person:{id:"p",email:"a@example.invalid"}});
 stub.invite.mockRejectedValueOnce(Error("offline"));
 const result=await registerExistingTenantAction({status:"idle"},form({email:"  A@example.invalid  "}));
 expect(result.status).toBe("success");
 expect(stub.invite).toHaveBeenCalledWith("org","p","id",undefined,"a@example.invalid");
 expect(result.message).toContain("Registrera inte avtalet igen");
});
it.each(["", "0", "1", "10", "36"])("F42 accepts whole notice months %s", async value=>{
 const result=await registerExistingTenantAction({status:"idle"},form({noticePeriodMonths:value}));
 expect(result.status).toBe("success");
 expect(stub.register.mock.calls[0][1].noticePeriodMonths).toBe(value ? Number(value) : undefined);
});
it.each(["1e1","37","3.5","3.0","-1","1a"])("F42 rejects malformed whole months %s",async value=>{
 expect((await registerExistingTenantAction({status:"idle"},form({noticePeriodMonths:value}))).status).toBe("error");
 expect(stub.register).not.toHaveBeenCalled();
});
it("F46 manual registration also requires an external system",async()=>{
 expect((await registerExistingTenantAction({status:"idle"},form({externalCustomerId:"ext-5"}))).status).toBe("error");
 expect(stub.register).not.toHaveBeenCalled();
});
it.each(["+46700123456","'+46700123456","'text","", "-9","=TEST()", "@name"])("F57 preserves %s through export, rent correction and remapping", phone=>{
 const headers="firstName;lastName;unitNumber;contractStartDate;rent;phone";
 const csv=headers+"\nTest;Person;X;2026-07-01;BAD;"+phone;
 const report=importErrorCsv(csv,[{row:1,status:"error",message:"=error"}]);
 expect(report).toContain("'=error");
 if(phone.startsWith("+"))expect(report).toContain(";'+" );
 const fixed=parseImportSource(report.replace(";BAD;",";7500;"));
 const mapped=mapImportSource(fixed,Object.fromEntries(headers.split(";").map(k=>[k,k])));
 expect(parseImportSource(mapped.csv).rows[0]).toEqual(["Test","Person","X","2026-07-01","7500",phone]);
});
