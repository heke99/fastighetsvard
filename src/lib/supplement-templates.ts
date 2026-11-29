export const SUPPLEMENT_TEMPLATES = [
  { id: "contact", label: "Kontaktuppgifter", body: "Vi behöver uppdaterade kontaktuppgifter för att kunna handlägga din ansökan. Kontrollera telefonnummer och e-postadress och meddela oss när uppgifterna stämmer." },
  { id: "income", label: "Inkomstunderlag", body: "Vi behöver ett aktuellt underlag för de inkomstuppgifter du angett i ansökan. Skicka de uppgifter som efterfrågas för den aktuella annonsen och ange vilken period underlaget gäller." },
  { id: "reference", label: "Boendereferens", body: "Vi behöver kontaktuppgifter till den boendereferens du angett. Komplettera med namn, telefonnummer eller e-postadress och vilken relation referensen har till ditt tidigare boende." },
  { id: "clarification", label: "Förtydliga uppgifter", body: "Vi behöver ett förtydligande av följande uppgifter i din ansökan:\n\nBeskriv gärna uppgifterna i ditt svar så att vi kan fortsätta handläggningen." },
] as const;

export function appendMessageTemplate(current: string, template: string, limit: number): string | null {
  const next = current.trim() ? `${current.trimEnd()}\n\n${template}` : template;
  return next.length <= limit ? next : null;
}
