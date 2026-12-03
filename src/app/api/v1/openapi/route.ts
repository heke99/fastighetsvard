import { NextResponse } from "next/server";
import { getBranding } from "@/lib/branding";

/** GET /api/v1/openapi – OpenAPI 3.0-dokumentation för API:t. */

const paginationParams = [
  { name: "page", in: "query", schema: { type: "integer", default: 1 } },
  { name: "per_page", in: "query", schema: { type: "integer", default: 25, maximum: 100 } },
];

const errorResponse = {
  description: "Fel",
  content: {
    "application/json": {
      schema: {
        type: "object",
        properties: {
          error: {
            type: "object",
            properties: {
              code: { type: "string" },
              message: { type: "string" },
              details: {},
            },
          },
        },
      },
    },
  },
};

const idempotencyErrorResponses = {
  "409": {
    ...errorResponse,
    description: "Idempotenskonflikt eller pågående operation. Vid idempotency_outcome_uncertain måste tidigare utfall kontrolleras; använd inte en ny nyckel.",
  },
  "503": {
    ...errorResponse,
    description: "Vid idempotency_completion_uncertain är skrivutfallet osäkert. Kontrollera tidigare utfall innan ett nytt skrivförsök och använd inte en ny nyckel.",
  },
};

const textField = { type: "string" };
const dateOrTimestamp = { anyOf: [{ type: "string", format: "date" }, { type: "string", format: "date-time" }] };
const requiredText = { ...textField, minLength: 1 };
const numberField = { type: "number" };
const currencyField = { ...textField, default: "SEK" };
const externalIdentity = {
  external_system: requiredText,
  external_id: requiredText,
};

function batchBody(key: string, required: string[], properties: Record<string, unknown>) {
  return {
    required: true,
    content: {
      "application/json": {
        schema: {
          type: "object",
          required: [key],
          properties: {
            [key]: {
              type: "array",
              minItems: 1,
              maxItems: 500,
              items: { type: "object", required, properties },
            },
          },
        },
      },
    },
  };
}

function objectBody(properties: Record<string, unknown>, required: string[] = []) {
  return {required:true,content:{"application/json":{schema:{type:"object",properties,required}}}};
}
const brand = getBranding();
const spec = {
  openapi: "3.0.3",
  info: {
    title: `${brand.brandName} Fastighets-API`,
    version: "1.0.1",
    description:
      "REST API för externa system (bokföring m.m.). Autentisering via API-nyckel som Bearer-token. " +
      "Muterande anrop stöder Idempotency-Key-header. Svar efter godkänd nyckel- och scopekontroll innehåller X-Request-Id och X-Correlation-Id.",
  },
  servers: [{ url: "/api/v1" }],
  components: {
    securitySchemes: {
      apiKey: { type: "http", scheme: "bearer", description: "API-nyckel som Bearer-token." },
    },
    parameters: {
      idempotencyKey: {
        name: "Idempotency-Key",
        in: "header",
        schema: { type: "string", maxLength: 200 },
        description: "Samma nyckel och body återger slutfört svar. En uttryckligen återförsöksbar batch kan behandlas igen med samma nyckel. Vid idempotency_outcome_uncertain (409) eller idempotency_completion_uncertain (503) måste tidigare utfall kontrolleras; använd inte en ny nyckel.",
      },
    },
  },
  security: [{ apiKey: [] }],
  paths: {
    "/customers": {
      get: {
        summary: "Lista kunder",
        parameters: [
          ...paginationParams,
          { name: "search", in: "query", schema: { type: "string" } },
          { name: "email", in: "query", schema: { type: "string" } },
          { name: "external_id", in: "query", schema: { type: "string" } },
          { name: "updated_since", in: "query", schema: { type: "string", format: "date-time" } },
          { name: "sort", in: "query", schema: { type: "string", enum: ["created_at", "-created_at", "last_name"] } },
        ],
        responses: { "200": { description: "Paginared lista av kunder" }, "401": errorResponse },
      },
      post: {
        summary: "Skapa kund (dubblettskyddad)",
        description:
          "Om external_system + external_customer_id eller e-post redan finns återanvänds den befintliga personen.",
        parameters: [{ $ref: "#/components/parameters/idempotencyKey" }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["first_name", "last_name"],
                properties: {
                  first_name: { type: "string" },
                  last_name: { type: "string" },
                  email: { type: "string", format: "email" },
                  phone: { type: "string" },
                  external_system: { type: "string" },
                  external_customer_id: { type: "string" },
                },
              },
            },
          },
        },
        responses: { "201": { description: "Skapad" }, "200": { description: "Befintlig återanvänd" }, "422": errorResponse, ...idempotencyErrorResponses },
      },
    },
    "/customers/{id}": {
      get: {
        summary: "Hämta kund",
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "Kund" }, "404": errorResponse },
      },
      patch: {
        summary: "Uppdatera kund",
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        requestBody: objectBody({first_name:{...requiredText,maxLength:100},last_name:{...requiredText,maxLength:100},email:{...textField,format:"email",nullable:true},phone:{...textField,maxLength:30,nullable:true},address:{...textField,maxLength:200,nullable:true},postal_code:{...textField,maxLength:10,nullable:true},city:{...textField,maxLength:100,nullable:true}}),
        responses: { "200": { description: "Uppdaterad" }, "404": errorResponse, "422":errorResponse },
      },
    },
    "/tenants": {
      get: {
        summary: "Lista hyresgäster",
        parameters: [...paginationParams, { name: "active", in: "query", schema: { type: "boolean" } }],
        responses: { "200": { description: "Paginared lista" } },
      },
    },
    "/invoices": {
      get: {
        summary: "Lista fakturor",
        description: "isCreditNote identifierar en kreditfaktura. creditsInvoiceId anger originalfakturans interna ID när kopplingen är känd. externalReferences innehåller referenser av typen invoice eller credit_note.",
        parameters: [
          ...paginationParams,
          { name: "status", in: "query", schema: { type: "string" } },
          { name: "person_id", in: "query", schema: { type: "string" } },
          { name: "contract_id", in: "query", schema: { type: "string" } },
          { name: "due_from", in: "query", schema: { type: "string", format: "date" } },
          { name: "due_to", in: "query", schema: { type: "string", format: "date" } },
        ],
        responses: { "200": { description: "Paginared lista" } },
      },
    },
    "/invoices/{id}": {
      get: {
        summary: "Hämta faktura med rader",
        description: "isCreditNote identifierar en kreditfaktura. creditsInvoiceId anger originalfakturans interna ID när kopplingen är känd. externalReferences innehåller referenser av typen invoice eller credit_note.",
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "Faktura" }, "404": errorResponse },
      },
    },
    "/invoices/sync": {
      post: {
        summary: "Pusha fakturor från bokföringssystem (idempotent)",
        description:
          "Fakturor identifieras med (external_system, external_id). Befintliga uppdateras, nya skapas. " +
          "Äldre tidsstämplar hoppas över. Utelämnade frivilliga fält behåller tidigare värden. " +
          "Angivna fakturarader ersätter tidigare rader. Fakturor utan matchad kund skickas till granskning.",
        parameters: [{ $ref: "#/components/parameters/idempotencyKey" }],
        requestBody: batchBody("invoices", [
          "external_system", "external_id", "invoice_number", "external_customer_id",
          "invoice_date", "due_date", "total_amount", "status",
        ], {
          ...externalIdentity,
          invoice_number: requiredText,
          external_customer_id: requiredText,
          external_contract_id: textField,
          invoice_date: textField,
          due_date: textField,
          period_start: textField,
          period_end: textField,
          total_amount: numberField,
          vat_amount: numberField,
          paid_amount: numberField,
          currency: { ...textField, description: "Standardvaluta för nya fakturor är SEK." },
          status: {
            ...textField,
            enum: ["draft", "sent", "partially_paid", "paid", "overdue",
              "reminded", "collection", "credited", "cancelled"],
          },
          ocr: textField,
          bankgiro: textField,
          reference: textField,
          is_credit_note: { type: "boolean", default: false },
          credits_external_invoice_id: textField,
          source_version: textField,
          source_updated_at: { type: "string", format: "date-time", description: "Källtidsstämpel med explicit tidszon." },
          lines: {
            type: "array",
            items: {
              type: "object",
              required: ["description", "quantity", "unit_price", "vat_rate", "amount"],
              properties: {
                description: requiredText,
                quantity: numberField,
                unit_price: numberField,
                vat_rate: numberField,
                amount: numberField,
              },
            },
          },
        }),
        responses: { "200": { description: "Alla fakturor behandlade" }, "207": { description: "Delresultat eller granskning; kontrollera data.failed, data.review och data.retryable. Varje resultatrad innehåller external_system och external_id. Återförsök samma body och nyckel bara när retryable är true." }, "409": { description: "Idempotenskonflikt, pågående operation eller osäkert tidigare utfall" }, "503": { description: "Kontrollera svarskoden: återförsök enbart uttryckligen återförsöksbar batch; vid osäkert utfall kontakta support" }, "422": errorResponse },
      },
    },
    "/payments": {
      get: {
        summary: "Lista betalningar",
        parameters: [
          ...paginationParams,
          { name: "from", in: "query", schema: dateOrTimestamp, description: "Tidigaste betaltid, inklusive. Ett datum utan klockslag börjar vid 00.00 UTC. Tidsstämplar kräver en tidszon." },
          { name: "to", in: "query", schema: dateOrTimestamp, description: "Ett datum utan klockslag inkluderar hela UTC-dagen fram till nästa midnatt. En explicit tidsstämpel med tidszon är en exakt inkluderande gräns." },
        ],
        responses: {
          "200": { description: "Lista med filtrerat totalantal i meta.total. En sida efter sista posten returnerar data: []." },
          "400": errorResponse,
          "401": errorResponse,
        },
      },
    },
    "/payments/sync": {
      post: {
        summary: "Pusha betalningar (idempotent per externt betalnings-ID)",
        description: "Ändrade betalningsuppgifter uppdaterar betalningen och dess fördelning. Fakturans betalda belopp och status kommer från fakturasynken.",
        parameters: [{ $ref: "#/components/parameters/idempotencyKey" }],
        requestBody: batchBody("payments", [
          "external_system", "external_id", "external_invoice_id", "amount", "paid_at",
        ], {
          ...externalIdentity,
          external_invoice_id: requiredText,
          amount: numberField,
          currency: currencyField,
          paid_at: textField,
          source_updated_at: { type: "string", format: "date-time" },
          method: textField,
          reference: textField,
        }),
        responses: { "200": { description: "Alla betalningar behandlade" }, "207": { description: "Delresultat eller granskning; kontrollera data.failed, data.review och data.retryable. Varje resultatrad innehåller external_system och external_id. Återförsök samma body och nyckel bara när retryable är true." }, "409": { description: "Idempotenskonflikt, pågående operation eller osäkert tidigare utfall" }, "503": { description: "Kontrollera svarskoden: återförsök enbart uttryckligen återförsöksbar batch; vid osäkert utfall kontakta support" } },
      },
    },
    "/contracts": {
      get: {
        summary: "Lista avtal",
        parameters: [
          ...paginationParams,
          { name: "status", in: "query", schema: { type: "string" } },
          { name: "unit_id", in: "query", schema: { type: "string" } },
          { name: "person_id", in: "query", schema: { type: "string" } },
        ],
        responses: { "200": { description: "Lista" } },
      },
    },
    "/units": {
      get: {
        summary: "Lista objekt",
        parameters: [
          ...paginationParams,
          { name: "status", in: "query", schema: { type: "string" } },
          { name: "type", in: "query", schema: { type: "string" } },
          { name: "city", in: "query", schema: { type: "string" } },
        ],
        responses: { "200": { description: "Lista" } },
      },
    },
    "/properties": { get: { summary: "Lista fastigheter", parameters: paginationParams, responses: { "200": { description: "Lista" } } } },
    "/buildings": { get: { summary: "Lista byggnader", parameters: paginationParams, responses: { "200": { description: "Lista" } } } },
    "/listings": { get: { summary: "Lista annonser", parameters: paginationParams, responses: { "200": { description: "Lista" } } } },
    "/listings/visibility": { get: {
      summary: "Stäm av annonsers publika synlighet",
      description: "Kräver listings:read. Läs aktuell katalogstatus efter en webhook eller vid periodisk avstämning. Passerad ansökningstid och manuella ändringar ingår. Okända annonser och annonser utanför organisationen ger exists=false.",
      parameters: [{ name: "id", in: "query", required: true, style: "form", explode: true,
        schema: { type: "array", minItems: 1, maxItems: 100, items: { type: "string" } } }],
      responses: { "200": { description: "Aktuell synlighet per id i data och kontrolltidpunkten i meta.checkedAt" },
        "400": { description: "Ogiltigt annonsurval" } },
    } },
    "/applications": { get: { summary: "Lista ansökningar", parameters: paginationParams, responses: { "200": { description: "Lista" } } } },
    "/maintenance-requests": {
      get: { summary: "Lista felanmälningar", parameters: paginationParams, responses: { "200": { description: "Lista" } } },
      post: {
        summary: "Skapa felanmälan",
        requestBody:objectBody({unit_id:textField,property_id:textField,category:requiredText,title:{...requiredText,maxLength:200},description:requiredText,priority:{...textField,enum:["LOW","NORMAL","HIGH","URGENT"]},is_emergency:{type:"boolean"}},["category","title","description"]),
        parameters: [{ $ref: "#/components/parameters/idempotencyKey" }],
        responses: {
          ...idempotencyErrorResponses,
          "201": {
            description: "Ärendet är sparat. Svaret är en kvittens. Hela ärendeposten återfinns i läslistan.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["data"],
                  properties: {
                    data: {
                      type: "object",
                      required: ["id", "request_number", "title", "status"],
                      properties: {
                        id: { type: "string" },
                        request_number: { type: "integer" },
                        title: { type: "string" },
                        status: { type: "string", enum: ["RECEIVED"] },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
    "/webhook-subscriptions": {
      get: { summary: "Lista webhook-prenumerationer", responses: { "200": { description: "Lista" } } },
      post: {
        summary: "Skapa webhook-prenumeration",
        parameters: [{ $ref: "#/components/parameters/idempotencyKey" }],
        requestBody:objectBody({url:{...textField,format:"uri",description:"HTTPS i produktion"},events:{type:"array",minItems:1,items:{type:"string"}}},["url","events"]),
        description: "Svaret innehåller `secret` (visas endast en gång) för HMAC-verifiering av leveranser.",
        responses: { "201": { description: "Skapad" }, ...idempotencyErrorResponses },
      },
    },
    "/webhook-subscriptions/{id}": {
      get: {
        summary: "Hämta webhook-prenumeration",
        description: "Kräver webhook-subscriptions:read.",
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "Prenumeration" }, "404": errorResponse },
      },
      delete: {
        summary: "Ta bort webhook-prenumeration",
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "Borttagen" }, "404": errorResponse },
      },
    },
  },
};

export async function GET() {
  return NextResponse.json(spec);
}
