import { expect, it } from "vitest";
import { parseContacts } from "@/lib/contact-import";

const header = "Förnamn;Efternamn;E-post;Källsystem;Kundnummer;Telefon";
const row = "Anna;Test;anna@example.org;Kundregister;1;";
it("keeps the previous contact shape stable for replay",()=>{
  expect(parseContacts(header+"\n"+row)).toEqual([{firstName:"Anna",lastName:"Test",email:"anna@example.org",externalSystem:"Kundregister",externalCustomerId:"1",phone:""}]);
});
it("imports address fields without losing entrances or apartment numbers",()=>{
  expect(parseContacts(header+";Adress;Postnummer;Ort\n"+row+";Testvägen 4 B lgh 1102;123 45;Testort")[0])
    .toMatchObject({address:"Testvägen 4 B lgh 1102",postalCode:"12345",city:"Testort"});
});
it("rejects ambiguous headers and malformed postcodes",()=>{
  expect(()=>parseContacts(header+";Adress;Gatuadress\n"+row+";A;B")).toThrow();
  expect(()=>parseContacts(header+";Postnummer\n"+row+";123")).toThrow();
});
