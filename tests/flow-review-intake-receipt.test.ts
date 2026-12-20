import {afterEach,beforeEach,describe,it,expect,vi} from "vitest";
const m=vi.hoisted(()=>({rpc:vi.fn(),from:vi.fn(),filters:[] as Array<[string,string,unknown]>,rows:{} as Record<string,unknown>}));
vi.mock("@/lib/auth",()=>({getClientIp:async()=>"127.0.0.1"}));
vi.mock("@/lib/branding",()=>({getBranding:()=>({brandSlug:"test-brand"})}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:()=>({rpc:m.rpc,from:m.from})}));
import {recoverGuestIntake,submitGuestMaintenance,submitGuestInterest} from "@/app/(public)/intake-actions";
import {issueIntakeRecoveryProof} from "@/lib/public-intake-recovery";
import {decryptSecret, encryptSecret} from "@/lib/crypto";
const op="7f96dc02-97a8-42ad-9bd2-1f65900eb399";
function form(kind:"maintenance"|"interest"){const f=new FormData();for(const [k,v] of Object.entries({operationId:op,name:"Example Person",email:"test@example.invalid",phone:"0701234567",website:"",city:"Vadstena",...(kind==="maintenance"?{address:"Testvägen 1",apartmentNumber:"1",commonArea:"no",masterKey:"no",description:"Vatten rinner inte undan."}:{rooms:"2",maxRent:"9000",moveIn:"",householdSize:"",wishes:"",listingSlug:""})}))f.set(k,v);return f;}
beforeEach(()=>{m.rpc.mockReset();m.from.mockReset();m.filters.length=0;m.rows={Brand:{id:"brand",organizationId:"org"},PublicIntake:{id:"intake",maintenanceRequestId:"request"},MaintenanceRequest:{requestNumber:123}};m.rpc.mockResolvedValue({data:{allowed:false},error:null});m.from.mockImplementation((table:string)=>{const q={select:()=>q,eq:(key:string,value:unknown)=>{m.filters.push([table,key,value]);return q;},maybeSingle:async()=>({data:m.rows[table]??null,error:null})};return q;});});
afterEach(() => vi.unstubAllEnvs());
describe("rate-limited exact receipt recovery",()=>{
 it("recovers a maintenance receipt without calling a creation command",async()=>{expect(await submitGuestMaintenance({status:"idle"},form("maintenance"))).toMatchObject({status:"saved",reference:"123"});expect(m.filters).toEqual(expect.arrayContaining([["Brand","slug","test-brand"],["PublicIntake","brandId","brand"],["PublicIntake","organizationId","org"],["PublicIntake","operationId",op],["PublicIntake","kind","maintenance"],["PublicIntake","requestHash",expect.stringMatching(/^[a-f0-9]{64}$/)],["MaintenanceRequest","organizationId","org"]]));expect(m.rpc).toHaveBeenCalledTimes(1);expect(m.rpc.mock.calls[0][0]).toBe("consume_rate_limit");});
 it("rejects a missing exact receipt and never creates after rate limiting",async()=>{delete m.rows.PublicIntake;expect(await submitGuestInterest({status:"idle"},form("interest"))).toMatchObject({status:"error"});expect(m.rpc).toHaveBeenCalledTimes(1);});
 it("recovers an interest receipt without reading maintenance data",async()=>{expect(await submitGuestInterest({status:"idle"},form("interest"))).toMatchObject({status:"saved",reference:"intake"});expect(m.from).not.toHaveBeenCalledWith("MaintenanceRequest");});
 it("never acknowledges a missing maintenance reference",async()=>{m.rpc.mockResolvedValue({data:{allowed:true,id:"intake"},error:null});expect(await submitGuestMaintenance({status:"idle"},form("maintenance"))).toMatchObject({status:"error"});});
});

describe("public intake receipt after a reload", () => {
  it("recovers an interest receipt in the same brand without calling a creation command", async () => {
    vi.stubEnv("APP_ENCRYPTION_KEY", "f".repeat(64));
    const proof = issueIntakeRecoveryProof("interest", "test-brand", op)!;
    expect(await recoverGuestIntake("interest", op, proof)).toMatchObject({ status: "saved", reference: "intake" });
    expect(m.filters).toEqual(expect.arrayContaining([
      ["Brand", "slug", "test-brand"], ["PublicIntake", "brandId", "brand"], ["PublicIntake", "organizationId", "org"],
      ["PublicIntake", "kind", "interest"], ["PublicIntake", "operationId", op],
    ]));
    expect(m.from).not.toHaveBeenCalledWith("MaintenanceRequest");
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("keeps receipts scoped to the type and brand while retaining maintenance recovery", async () => {
    vi.stubEnv("APP_ENCRYPTION_KEY", "f".repeat(64));
    const maintenanceProof = issueIntakeRecoveryProof("maintenance", "test-brand", op)!;
    const otherBrand = issueIntakeRecoveryProof("interest", "other-brand", op)!;
    expect(await recoverGuestIntake("interest", op, maintenanceProof)).toBeNull();
    expect(await recoverGuestIntake("interest", op, otherBrand)).toBeNull();
    expect(m.from).not.toHaveBeenCalled();
    expect(await recoverGuestIntake("maintenance", op, maintenanceProof)).toMatchObject({ status: "saved", reference: "123" });
  });

  it("uses the same key bytes with or without environment quotes and surrounding space", async () => {
    const key = "a0".repeat(32);
    vi.stubEnv("APP_ENCRYPTION_KEY", key);
    const proof = issueIntakeRecoveryProof("maintenance", "test-brand", op)!;
    const frozenMail = encryptSecret("synthetic receipt");

    vi.stubEnv("APP_ENCRYPTION_KEY", ` " ${key.toUpperCase()} "\n`);
    expect(await recoverGuestIntake("maintenance", op, proof)).toMatchObject({ status: "saved", reference: "123" });
    expect(decryptSecret(frozenMail)).toBe("synthetic receipt");
  });

  it("preserves the unavailable receipt outcome for invalid key bytes", () => {
    vi.stubEnv("APP_ENCRYPTION_KEY", "x".repeat(64));
    expect(issueIntakeRecoveryProof("interest", "test-brand", op)).toBeUndefined();
    expect(() => encryptSecret("synthetic receipt")).toThrow("APP_ENCRYPTION_KEY måste vara 64 hex-tecken");
  });
});

it("F06 never retries a withdrawn listing as a general interest",async()=>{
  const data=form("interest");
  data.set("listingSlug","withdrawn");
  m.rpc.mockImplementation(async (name:string)=>name==="consume_rate_limit"
    ? {data:{allowed:true}} : {error:{message:"invalid_interest_listing",code:"22023"}});
  const result=await submitGuestInterest({status:"idle"},data);
  expect(result).toMatchObject({status:"error",fields:{listingSlug:expect.stringMatching(/inte längre tillgänglig/)}});
  const calls=m.rpc.mock.calls.filter(([name])=>name==="submit_public_intake");
  expect(calls).toHaveLength(1);
  expect(calls[0][1].p_payload.listingSlug).toBe("withdrawn");
});
