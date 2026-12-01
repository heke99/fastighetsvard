import {describe,it,expect} from "vitest";
import {maintenanceIntakeSchema,interestIntakeSchema} from "@/lib/public-intake";
const common={operationId:"7f96dc02-97a8-42ad-9bd2-1f65900eb399",name:"Exempel Person",email:"EXAMPLE@example.invalid",phone:"070 123 4567",website:""};
const maintenance={...common,city:"Vadstena",address:"Exempelgatan 1",apartmentNumber:"1101",commonArea:"no",masterKey:"no",description:"Vattnet rinner inte undan."};
describe("public guest intake",()=>{
 it("accepts new cities without a code release",()=>{const value={...common,city:"Linköping",rooms:"2",maxRent:"9000",moveIn:"",householdSize:"",wishes:"",listingSlug:""};expect(interestIntakeSchema.safeParse(value).success).toBe(true);expect(interestIntakeSchema.safeParse({...value,city:" "}).success).toBe(false);expect(interestIntakeSchema.safeParse({...value,city:"x".repeat(101)}).success).toBe(false);});
 it.each(["-----",".....","+++++","12-34","1234567890123456","070+1234567"])("rejects unusable contact telephone %s",phone=>{expect(maintenanceIntakeSchema.safeParse({...maintenance,phone}).success).toBe(false);});
 it.each(["070 123 4567","+46 (0)70 123 45 67"])("accepts a contact telephone %s",phone=>{expect(maintenanceIntakeSchema.safeParse({...maintenance,phone}).success).toBe(true);});
 it("validates required maintenance information without an account",()=>{expect(maintenanceIntakeSchema.safeParse(maintenance).success).toBe(true);expect(maintenanceIntakeSchema.safeParse({...maintenance,apartmentNumber:""}).success).toBe(false);expect(maintenanceIntakeSchema.safeParse({...maintenance,masterKey:""}).success).toBe(false);});
 it("accepts a common area without apartment number",()=>{expect(maintenanceIntakeSchema.safeParse({...maintenance,commonArea:"yes",apartmentNumber:""}).success).toBe(true);});
 it("validates the interest form and rejects spam honeypot",()=>{const value={...common,city:"Skänninge",rooms:"2",maxRent:"9000",moveIn:"Flexibel",householdSize:"2",wishes:"",listingSlug:""};expect(interestIntakeSchema.safeParse(value).success).toBe(true);expect(interestIntakeSchema.safeParse({...value,website:"spam"}).success).toBe(false);expect(interestIntakeSchema.safeParse({...value,maxRent:"-1"}).success).toBe(false);});
});
