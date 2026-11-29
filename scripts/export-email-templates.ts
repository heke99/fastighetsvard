/**
 * Local, synthetic export; no mail or provider request is made.
 * npx --no-install vite-node --config vitest.config.ts scripts/export-email-templates.ts /absolute/output
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { EMAIL_TEMPLATE_PREVIEWS, renderFaddeboEmail } from "@/lib/email-templates";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = path.resolve(process.argv[2] ?? path.join(root, "docs/email-templates-export"));
const authManifest = JSON.parse(await readFile(path.join(root, "supabase/templates/manifest.json"), "utf8")) as {
  templates: Array<{ id: string; kind: "authentication" | "security"; subject: string; file: string; variables: string[] }>
};
const logo = `data:image/png;base64,${(await readFile(path.join(root, "public/brand/faddebo-mark.png"))).toString("base64")}`;
const escapeHtml = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
const jsonForScript = (value: unknown) => JSON.stringify(value).replaceAll("<", "\\u003c").replaceAll(">", "\\u003e").replaceAll("&", "\\u0026");

function htmlToPreviewText(html: string) {
  return html.replace(/<head[\s\S]*?<\/head>/gi, "").replace(/<div[^>]*display:none[^>]*>[\s\S]*?<\/div>/gi, "")
    .replace(/<br\s*\/?\s*>/gi, "\n").replace(/<\/(p|h1|h2|tr|table)>/gi, "\n\n").replace(/<[^>]+>/g, "")
    .replace(/&(amp|lt|gt|quot|apos|nbsp|#039);/g, (_match, key: string) => ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#039": "'" }[key] ?? ""))
    .replace(/^[ \t]+/gm, "").replace(/\n{3,}/g, "\n\n").trim();
}

type GalleryEntry = { id: string; label: string; group: "authentication" | "security" | "application"; subject: string; html: string; text: string; source: string; variables: string[]; file: string };
const entries: GalleryEntry[] = [];
const providerTemplates: Array<Record<string, unknown>> = [];
await mkdir(path.join(output, "application"), { recursive: true });
await mkdir(path.join(output, "supabase-preview"), { recursive: true });
await mkdir(path.join(output, "supabase-source"), { recursive: true });

const authExamples: Record<string, string> = {
  SiteURL: "https://faddebo.se", TokenHash: "EXEMPEL_INTE_EN_GILTIG_LANK", Token: "123456",
  NewEmail: "ny@exempel.invalid", OldEmail: "tidigare@exempel.invalid", Email: "konto@exempel.invalid",
  Phone: "Nytt telefonnummer", OldPhone: "Tidigare telefonnummer", Provider: "Google", FactorType: "TOTP",
};

for (const template of authManifest.templates) {
  const source = await readFile(path.join(root, template.file), "utf8");
  const unknown = [...source.matchAll(/\{\{\s*\.([A-Za-z]+)\s*\}\}/g)].filter((match) => !(match[1] in authExamples));
  if (unknown.length) throw new Error(`Missing preview variables in ${template.id}`);
  const html = source.replace(/\{\{\s*\.([A-Za-z]+)\s*\}\}/g, (_match, variable: string) => escapeHtml(authExamples[variable]))
    .replaceAll('src="https://faddebo.se/brand/faddebo-mark.png"', `src="${logo}"`);
  if (/\{\{/.test(html)) throw new Error(`Unresolved Go expression in ${template.id}`);
  const text = htmlToPreviewText(html);
  const file = `supabase-preview/${template.id}.html`;
  await writeFile(path.join(output, file), html);
  await writeFile(path.join(output, "supabase-preview", `${template.id}.txt`), text);
  await writeFile(path.join(output, "supabase-source", `${template.id}.html`), source);
  entries.push({ id: `supabase-${template.id}`, label: template.subject, group: template.kind, subject: template.subject, html, text, source, variables: template.variables, file });
}

for (const template of EMAIL_TEMPLATE_PREVIEWS) {
  const rendered = renderFaddeboEmail(template.id, template.variables);
  const file = `application/${template.id}.html`;
  await writeFile(path.join(output, file), rendered.html);
  await writeFile(path.join(output, "application", `${template.id}.txt`), rendered.text);

  // Render with valid synthetic values, then replace those exact sentinels with
  // Resend's semantic variables. Runtime still uses the escaped local renderer.
  const variables = { ...template.variables } as Record<string, unknown>;
  const replacements: Array<{ sentinel: string; key: string }> = [];
  for (const [key, value] of Object.entries(variables)) {
    if (typeof value !== "string") continue;
    const providerKey = key.replace(/([a-z])([A-Z])/g, "$1_$2").toUpperCase();
    const sentinel = key === "actionUrl" ? "https://faddebo.se/TEMPLATE_ACTION_URL" : key === "code" ? "846291" : `TEMPLATE_${providerKey}_VALUE`;
    variables[key] = sentinel;
    replacements.push({ sentinel, key: providerKey });
  }
  const provider = renderFaddeboEmail(template.id, variables as never);
  const substitute = (source: string) => replacements.reduce((text, item) => text.replaceAll(item.sentinel, `{{{${item.key}}}}`), source);
  const providerHtml = substitute(provider.html);
  const providerText = substitute(provider.text);
  const providerSubject = substitute(provider.subject);
  providerTemplates.push({ id: template.id, name: `FaddeBo · ${template.label}`, alias: `faddebo-${template.id}`, from: "FaddeBo <info@faddebo.se>", replyTo: "info@faddebo.se", subject: providerSubject,
    html: providerHtml, text: providerText, variables: replacements.map(({ key }) => ({ key, type: "string" })),
    use: "reference-only", runtimeAuthority: "src/lib/email-templates.ts", notes: "Runtime renders and escapes variables locally, freezes the full payload, and sends HTML/text. These provider copies are not an activated sending flow." });
  entries.push({ id: template.id, label: template.label, group: "application", ...rendered, source: providerHtml, variables: replacements.map(({ key }) => key), file });
}

const gallery = `<!doctype html>
<html lang="sv"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>FaddeBo · Mejlbibliotek</title>
<style>
:root{color-scheme:light;--green:#153d20;--ink:#263526;--muted:#687162;--cream:#f4f3ed;--line:#d9dfd3}*{box-sizing:border-box}body{margin:0;background:var(--cream);color:var(--ink);font-family:Arial,Helvetica,sans-serif}button,input{font:inherit}button{cursor:pointer}button:focus-visible,input:focus-visible{outline:3px solid #bdc9a7;outline-offset:3px}.top{display:flex;align-items:center;justify-content:space-between;padding:22px 34px;background:var(--green);color:white;gap:18px}.wordmark{font:26px Georgia,serif;letter-spacing:3px}.top p{margin:0;color:#e0e9d8;font-size:12px}.top span{display:block;margin-top:6px;font:12px Arial,sans-serif;letter-spacing:0}.badge{border:1px solid #79906f;border-radius:100px;padding:9px 14px;font-size:12px;white-space:nowrap}.hero{padding:30px 34px 26px;display:flex;justify-content:space-between;gap:28px;align-items:flex-end}.hero h1{font:38px/1.15 Georgia,serif;margin:0 0 12px;color:var(--green)}.hero p{font-size:14px;line-height:1.6;color:var(--muted);margin:0;max-width:660px}.counts{display:flex;gap:20px;flex-shrink:0}.counts strong{display:block;color:var(--green);font:28px Georgia,serif}.counts span{font-size:11px;color:var(--muted)}.workspace{display:grid;grid-template-columns:286px minmax(0,1fr);gap:22px;padding:0 34px 34px;max-width:1600px;margin:auto}.sidebar,.detail{min-width:0;background:white;border:1px solid var(--line);border-radius:14px;overflow:hidden}.sidebar{align-self:start}.searchwrap{padding:18px 16px 12px}.searchwrap label{font-size:12px;color:var(--muted);display:block;margin-bottom:7px}.searchwrap input{border:1px solid #cbd4c3;background:#fcfdfb;border-radius:7px;padding:11px 12px;width:100%;min-width:0;font-size:13px}.filters{display:flex;gap:5px;padding:0 16px 15px;flex-wrap:wrap}.filters button{border:1px solid #d9dfd3;background:white;border-radius:100px;padding:6px 10px;color:var(--muted);font-size:11px}.filters button[aria-pressed=true]{background:#eaf0e3;border-color:#9bae8b;color:var(--green)}.template-list{max-height:730px;overflow:auto;border-top:1px solid #e6e9e1;padding:7px}.item{display:block;text-align:left;border:0;border-left:3px solid transparent;border-radius:6px;background:transparent;width:100%;padding:13px 10px;color:var(--ink);font-size:13px;line-height:1.35}.item small{display:block;font-size:10px;margin:5px 0 0;color:var(--muted);letter-spacing:.3px}.item:hover{background:#f6f8f2}.item[aria-current=true]{border-left-color:var(--green);background:#edf2e7;color:var(--green);font-weight:700}.empty{font-size:13px;padding:20px;color:var(--muted)}.detail-head{padding:24px 26px 18px;border-bottom:1px solid var(--line)}.eyebrow{font-size:11px;letter-spacing:1px;text-transform:uppercase;color:#5f7455;margin:0 0 10px}.detail-head h2{font:25px/1.3 Georgia,serif;color:var(--green);margin:0 0 14px;overflow-wrap:anywhere}.meta{display:grid;grid-template-columns:70px 1fr;gap:7px 10px;font-size:12px;color:var(--muted)}.meta strong{font-weight:400;color:var(--ink)}.toolbar{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 20px;border-bottom:1px solid var(--line);flex-wrap:wrap}.tabs,.sizes{display:flex;gap:5px}.tabs button,.sizes button,.download{padding:8px 10px;border:1px solid transparent;border-radius:6px;background:white;color:var(--muted);font-size:12px}.tabs button[aria-selected=true],.sizes button[aria-pressed=true]{background:#edf2e7;border-color:#d9e2ce;color:var(--green)}.download{border-color:#d9dfd3}.canvas{padding:24px 12px;background:#e9ece4;min-height:600px;overflow:auto}.mail-frame{width:100%;max-width:680px;margin:auto;background:white;box-shadow:0 3px 18px #1b36131a;transition:max-width .15s;border-radius:10px;overflow:hidden}.mail-frame.mobile{max-width:375px}.mail-frame iframe{display:block;width:100%;border:0;height:1050px;background:#f4f3ed}.text-panel{white-space:pre-wrap;overflow-wrap:anywhere;font:14px/1.75 Arial,sans-serif;margin:0 auto;padding:28px;background:white;max-width:680px;border-radius:10px;color:#263526}.source-panel{font:11px/1.65 ui-monospace,monospace;white-space:pre-wrap;overflow-wrap:anywhere}.info{display:flex;justify-content:space-between;gap:20px;padding:15px 22px;color:var(--muted);font-size:11px;line-height:1.6;background:#fbfcf9}.info code{font-size:10px;overflow-wrap:anywhere}#status{padding:12px 18px;font-size:11px;color:#66725c;border-top:1px solid #e6e9e1}body.mobile-only .counts{display:none}[hidden]{display:none!important}@media(max-width:900px){.counts{display:none}.workspace{grid-template-columns:240px minmax(0,1fr);padding:0 18px 22px;gap:14px}.top{padding:20px}.hero{padding:26px 20px}.detail-head{padding:20px}.toolbar{padding:12px}.hero h1{font-size:32px}}@media(max-width:650px){.workspace{display:block;padding:0 12px 20px}.sidebar{margin-bottom:16px}.template-list{max-height:210px}.top{padding:18px 16px}.top .badge{display:none}.hero{padding:24px 16px}.hero h1{font-size:30px}.hero p{font-size:13px}.detail-head h2{font-size:23px}.canvas{padding:14px 6px}.toolbar{gap:8px}.info{display:block;padding:14px}.info code{display:block;margin-top:7px}.meta{grid-template-columns:55px 1fr;font-size:11px}}
</style></head><body>
<header class="top"><div class="wordmark">FADDEBO<span>Mejlbibliotek</span></div><div class="badge">Förhandsvisning med exempeldata</div><p>info@faddebo.se<br><span>Avsändare och svar till FaddeBo</span></p></header>
<section class="hero"><div><h1>Tydliga mejl, hela vägen hem.</h1><p>Granska konto-, säkerhets- och boendemeddelanden. Växla mellan dator och mobil eller läs textversionen. Alla uppgifter här är exempel; inga mejl skickas och länkarna är avstängda.</p></div><div class="counts"><div><strong>${entries.filter(entry => entry.group === "authentication").length}</strong><span>Kontomallar</span></div><div><strong>${entries.filter(entry => entry.group === "security").length}</strong><span>Säkerhet</span></div><div><strong>${entries.filter(entry => entry.group === "application").length}</strong><span>Plattform</span></div></div></section>
<main class="workspace"><aside class="sidebar" aria-label="Välj mejlmall"><div class="searchwrap"><label for="search">Hitta en mall</label><input id="search" type="search" placeholder="Sök exempelvis lösenord eller visning"></div><div class="filters" aria-label="Filtrera mallar"><button data-filter="all" aria-pressed="true">Alla</button><button data-filter="authentication" aria-pressed="false">Konto</button><button data-filter="security" aria-pressed="false">Säkerhet</button><button data-filter="application" aria-pressed="false">Plattform</button></div><nav class="template-list" id="list" aria-label="Mejlmallar"></nav><div id="status" aria-live="polite"></div></aside>
<section class="detail" aria-label="Vald mejlmall"><div class="detail-head"><p class="eyebrow" id="category"></p><h2 id="subject"></h2><div class="meta"><span>Från</span><strong>FaddeBo &lt;info@faddebo.se&gt;</strong><span>Till</span><strong>exempel@mottagare.invalid</strong></div></div><div class="toolbar"><div class="tabs" role="tablist" aria-label="Visningsläge"><button role="tab" data-mode="html" aria-selected="true">Förhandsvisning</button><button role="tab" data-mode="text" aria-selected="false">Text</button><button role="tab" data-mode="source" aria-selected="false">Mallkod</button></div><div class="sizes" aria-label="Skärmstorlek"><button data-size="desktop" aria-pressed="true">Dator</button><button data-size="mobile" aria-pressed="false">Mobil</button></div><button class="download" id="download">Ladda ner HTML</button></div><div class="canvas"><div class="mail-frame" id="frame-wrap"><iframe id="frame" title="Förhandsvisning av valt mejl" sandbox="allow-same-origin"></iframe></div><pre class="text-panel" id="text" hidden></pre><pre class="text-panel source-panel" id="source" hidden></pre></div><footer class="info"><span id="hint">Exempeldata. Leverans och aktivering verifieras separat.</span><code id="template-id"></code></footer></section></main>
<script>
const templates=${jsonForScript(entries)};
const labels={authentication:'Supabase · konto',security:'Supabase · säkerhetsavisering',application:'FaddeBo · plattformsmeddelande'};
let selected=templates[0].id,filter='all',mode='html';
const element=id=>document.getElementById(id);
const frame=element('frame');
function list(){const q=element('search').value.toLocaleLowerCase('sv');const visible=templates.filter(t=>(filter==='all'||t.group===filter)&&[t.label,t.subject,t.id].join(' ').toLocaleLowerCase('sv').includes(q));element('list').replaceChildren();for(const t of visible){const b=document.createElement('button');b.className='item';b.setAttribute('aria-current',String(t.id===selected));b.textContent=t.label;const s=document.createElement('small');s.textContent=labels[t.group];b.appendChild(s);b.onclick=()=>{selected=t.id;show();list()};element('list').appendChild(b)}if(!visible.length){const p=document.createElement('p');p.className='empty';p.textContent='Ingen mall matchar din sökning.';element('list').appendChild(p)}element('status').textContent=visible.length+' av '+templates.length+' mallar visas'}
function show(){const t=templates.find(t=>t.id===selected);element('category').textContent=labels[t.group];element('subject').textContent=t.subject;element('text').textContent=t.text;element('source').textContent=t.source;element('template-id').textContent=t.id;frame.srcdoc=t.html;element('hint').textContent=mode==='source'?'Mallkod med variabler. Kontrollera alltid koppling och leverans före aktivering.':'Exempeldata. Leverans och aktivering verifieras separat.';element('frame-wrap').hidden=mode!=='html';element('text').hidden=mode!=='text';element('source').hidden=mode!=='source';for(const b of document.querySelectorAll('[data-mode]'))b.setAttribute('aria-selected',String(b.dataset.mode===mode))}
frame.addEventListener('load',()=>{try{const doc=frame.contentDocument;doc.addEventListener('click',event=>{if(event.target.closest('a')){event.preventDefault();element('hint').textContent='Länken är avstängd i den här förhandsvisningen.'}},true);const height=Math.max(doc.body.scrollHeight,doc.documentElement.scrollHeight);frame.style.height=Math.min(Math.max(height,650),1800)+'px'}catch{}});
element('search').addEventListener('input',list);
for(const b of document.querySelectorAll('[data-filter]'))b.onclick=()=>{filter=b.dataset.filter;for(const c of document.querySelectorAll('[data-filter]'))c.setAttribute('aria-pressed',String(c===b));list()};
for(const b of document.querySelectorAll('[data-mode]'))b.onclick=()=>{mode=b.dataset.mode;show()};
for(const b of document.querySelectorAll('[data-size]'))b.onclick=()=>{element('frame-wrap').classList.toggle('mobile',b.dataset.size==='mobile');for(const c of document.querySelectorAll('[data-size]'))c.setAttribute('aria-pressed',String(c===b));setTimeout(()=>{try{frame.style.height=Math.min(Math.max(frame.contentDocument.body.scrollHeight,650),1800)+'px'}catch{}},180)};
element('download').onclick=()=>{const t=templates.find(t=>t.id===selected);const u=URL.createObjectURL(new Blob([t.source],{type:'text/html;charset=utf-8'}));const a=document.createElement('a');a.href=u;a.download='faddebo-'+t.id+'.html';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)};
list();show();
</script></body></html>`;

await writeFile(path.join(output, "faddebo-mejlmallar.html"), gallery);
await writeFile(path.join(output, "manifest.json"), JSON.stringify({ schemaVersion: 1, sender: "FaddeBo <info@faddebo.se>", replyTo: "info@faddebo.se", previewData: "synthetic", templates: entries.map(({ html: _html, text: _text, source: _source, ...metadata }) => metadata) }, null, 2));
await writeFile(path.join(output, "resend-reference-templates.json"), JSON.stringify({ use: "reference-only", templates: providerTemplates }, null, 2));
await writeFile(path.join(output, "README.md"), `# FaddeBo – mejlmallar\n\nÖppna \`faddebo-mejlmallar.html\` för att granska samtliga ${entries.length} mallar. Filen fungerar utan server. Alla förhandsvisningar använder påhittade uppgifter. Inga mejl skickas.\n\n- \`application/\`: färdiga exempel i HTML och text; programmets typade renderer är källan för skarpa utskick.\n- \`supabase-source/\`: originalmallar med Supabase Go-variabler, redo för konfigurationsflödet.\n- \`supabase-preview/\`: läsbara exempel; textversionerna är härledda för granskning.\n- \`resend-reference-templates.json\`: referensmallar med semantiska Resend-variabler. De är inte aktiverade eller inkopplade via Resend-template-ID.\n- \`manifest.json\`: ämnesrader, filer och variabelnamn.\n\nUtskick använder programmets lokala HTML/text-rendering för att hålla sparade omförsök identiska. Publicera inte förhandsvisningarnas exempel-URL:er som skarpa aktiveringslänkar. Avsändardomän, SMTP och leverans måste verifieras separat.\n`);
console.log(JSON.stringify({ output, templates: entries.length, application: EMAIL_TEMPLATE_PREVIEWS.length, supabase: authManifest.templates.length, gallery: path.join(output, "faddebo-mejlmallar.html") }));
