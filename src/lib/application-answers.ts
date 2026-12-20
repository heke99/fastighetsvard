const answerLabels: Readonly<Record<string, string>> = {
  hyresratt: "Hyresrätt",
  bostadsratt: "Bostadsrätt",
  villa: "Villa/radhus",
  inneboende: "Inneboende",
  hos_foraldrar: "Hos föräldrar",
  anstalld: "Anställd",
  egen_foretagare: "Egen företagare",
  student: "Student",
  pensionar: "Pensionär",
  arbetssokande: "Arbetssökande",
  tillsvidare: "Tillsvidare",
  visstid: "Visstid",
  provanstallning: "Provanställning",
  timanstallning: "Timanställning",
  annat: "Annat",
};

export function formatAnswer(value: string | null) {
  return value && Object.hasOwn(answerLabels, value) ? answerLabels[value] : value;
}
