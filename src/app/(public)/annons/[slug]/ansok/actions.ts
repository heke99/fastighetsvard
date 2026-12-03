"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { getCurrentUserSession } from "@/lib/auth";
import { MAX_APPLICATION_MONTHLY_INCOME } from "@/lib/application-income";
import { submitApplication } from "@/lib/services/applications";
import { createAdminClient } from "@/lib/supabase/admin";

export interface ApplicationFormState {
  status: "idle" | "error";
  message?: string;
  fieldErrors?: Record<string, string>;
}

const unavailableSession: ApplicationFormState = {
  status: "error",
  message: "Behörigheten kunde inte verifieras just nu. Uppgifterna finns kvar här. Försök igen om en stund.",
};
const missingSession: ApplicationFormState = {
  status: "error",
  message: "Din session har gått ut. Logga in igen för att skicka ansökan. Uppgifterna finns kvar här.",
};

const shortAnswer = z.string().trim().max(500, "Högst 500 tecken.").optional();
const longAnswer = z.string().trim().max(4000, "Högst 4 000 tecken.").optional();
const schema = z.object({
  listingId: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/, "Annonsen kunde inte identifieras."),
  slug: z.string().min(1).max(300),
  idempotencyKey: z.string().uuid("Ogiltig idempotensnyckel."),
  desiredMoveInDate: z.union([z.literal(""), z.string().date("Ange ett giltigt inflyttningsdatum.")]).optional(),
  isInternalTransfer: z.literal("1").optional(),
  currentHousing: z.enum(["","hyresratt","bostadsratt","villa","inneboende","hos_foraldrar","annat"], {error:"Välj en giltig boendeform."}).optional(),
  currentLandlord: shortAnswer,
  employment: z.enum(["anstalld","egen_foretagare","student","pensionar","arbetssokande","annat"], {error:"Ange din sysselsättning."}),
  employer: shortAnswer,
  employmentType: z.enum(["","tillsvidare","visstid","provanstallning","timanstallning"], {error:"Välj en giltig anställningsform."}).optional(),
  monthlyIncome: z.string().min(1, "Ange din månadsinkomst."),
  otherIncome: shortAnswer,
  references: longAnswer,
  pets: shortAnswer,
  vehicles: shortAnswer,
  specialNeeds: longAnswer,
  message: longAnswer,
  consent: z.literal("1", { error: "Bekräfta att du tagit del av integritetsinformationen." }),
});

const commercialSchema = schema.pick({listingId:true,slug:true,idempotencyKey:true,desiredMoveInDate:true,consent:true}).extend({
  businessName: z.string().trim().min(2,"Ange företagets eller verksamhetens namn.").max(150),
  businessNumber: z.string().trim().max(40).optional(),
  intendedUse: z.string().trim().min(10,"Beskriv hur lokalen ska användas.").max(2000),
  message: z.string().trim().max(1500).optional(),
});

export async function submitCommercialApplicationAction(_prev: ApplicationFormState, formData: FormData): Promise<ApplicationFormState> {
  const { status, user } = await getCurrentUserSession();
  if (status === "unavailable") return unavailableSession;
  if (!user?.personId || !user.organizationId) return missingSession;
  const parsed = commercialSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return {status:"error",message:"Kontrollera fälten nedan.",fieldErrors:Object.fromEntries(parsed.error.issues.map(issue=>[issue.path.join("."),issue.message]))};
  const data = parsed.data;
  let applicationId: string;
  try {
    // Look up only the category of the authenticated organization's exact listing.
    // The canonical command still enforces publication for new submissions, and can replay a saved receipt.
    const {data: listing,error} = await createAdminClient().from("Listing").select("id,category").eq("organizationId",user.organizationId).eq("id",data.listingId).eq("slug",data.slug).maybeSingle();
    if (error || listing?.category !== "COMMERCIAL") return {status:"error",message:"Lokalannonsen kunde inte verifieras. Öppna annonsen igen."};
    const message = ["Verksamhet: "+data.businessName, data.businessNumber ? "Organisationsnummer: "+data.businessNumber : "", "Användning av lokalen: "+data.intendedUse, data.message ? "Övriga uppgifter: "+data.message : ""].filter(Boolean).join("\n\n");
    const receipt = await submitApplication(user.organizationId,{listingId:data.listingId,personId:user.personId,idempotencyKey:data.idempotencyKey,desiredMoveInDate:data.desiredMoveInDate?new Date(data.desiredMoveInDate):undefined,isInternalTransfer:false,message});
    if (typeof receipt?.applicationId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(receipt.applicationId)) throw new Error("Ansökan saknar en verifierbar sparad kvittens. Kontrollera Mina ansökningar innan du försöker igen.");
    applicationId=receipt.applicationId;
  } catch (error) {return {status:"error",message:error instanceof Error?error.message:"Kunde inte skicka ansökan."};}
  redirect(`/mina-sidor/ansokningar?skickad=${encodeURIComponent(applicationId)}`);
}

export async function submitApplicationAction(
  _prev: ApplicationFormState,
  formData: FormData
): Promise<ApplicationFormState> {
  const { status, user } = await getCurrentUserSession();
  if (status === "unavailable") return unavailableSession;
  if (!user?.personId || !user.organizationId) return missingSession;

  const raw = Object.fromEntries(formData.entries());
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      fieldErrors[issue.path.join(".")] = issue.message;
    }
    return { status: "error", message: "Kontrollera fälten nedan.", fieldErrors };
  }
  const data = parsed.data;
  const incomeText = data.monthlyIncome.trim().replace(",", ".");
  const income = /^\d+(?:\.\d{1,2})?$/.test(incomeText) ? Number(incomeText) : NaN;
  if (!Number.isFinite(income) || income < 0 || income > MAX_APPLICATION_MONTHLY_INCOME) {
    return {
      status: "error",
      message: "Kontrollera fälten nedan.",
      fieldErrors: { monthlyIncome: "Ogiltig inkomst." },
    };
  }

  let applicationId: string;
  try {
    const receipt = await submitApplication(user.organizationId, {
      listingId: data.listingId,
      personId: user.personId,
      idempotencyKey: data.idempotencyKey,
      desiredMoveInDate: data.desiredMoveInDate ? new Date(data.desiredMoveInDate) : undefined,
      isInternalTransfer: data.isInternalTransfer === "1",
      currentHousing: data.currentHousing || undefined,
      currentLandlord: data.currentHousing === "hyresratt" ? data.currentLandlord || undefined : undefined,
      employment: data.employment,
      employer: data.employment === "anstalld" ? data.employer || undefined : undefined,
      employmentType: data.employment === "anstalld" ? data.employmentType || undefined : undefined,
      monthlyIncome: income,
      otherIncome: data.otherIncome || undefined,
      references: data.references || undefined,
      pets: data.pets || undefined,
      vehicles: data.vehicles || undefined,
      specialNeeds: data.specialNeeds || undefined,
      message: data.message || undefined,
    });
    if (typeof receipt?.applicationId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(receipt.applicationId)) throw new Error("Ansökan saknar en verifierbar sparad kvittens. Kontrollera Mina ansökningar innan du försöker igen.");
    applicationId = receipt.applicationId;
  } catch (e) {
    return { status: "error", message: e instanceof Error ? e.message : "Kunde inte skicka ansökan." };
  }

  redirect(`/mina-sidor/ansokningar?skickad=${encodeURIComponent(applicationId)}`);
}
