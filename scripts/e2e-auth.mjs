import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";

function localOrigin(value) {
  const url = new URL(value);
  assert.equal(url.protocol, "http:");
  assert.equal(url.hostname, "127.0.0.1", "Auth fixtures require a local disposable environment");
  return url.origin;
}

const app = localOrigin(process.env.E2E_BASE_URL);
const supabase = localOrigin(process.env.NEXT_PUBLIC_SUPABASE_URL);
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const serviceKey = process.env.SUPABASE_SECRET_KEY;
assert.ok(publishableKey && serviceKey, "Local Supabase credentials are required");
const admin = createClient(supabase, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

async function createAccount(name, owner = false) {
  const email = `faddebo-${randomUUID()}@example.com`;
  const password = `Aa9!${randomUUID()}`;
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { first_name: name, last_name: "CITest" },
  });
  assert.ok(!error && data.user, `Create ${name} fixture: ${error?.code ?? "missing user"}`);

  if (owner) {
    const profile = await admin.rpc("bootstrap_faddebo_owner", {
      p_email: email,
      p_first_name: name,
      p_last_name: "CITest",
    });
    assert.ok(!profile.error && profile.data?.role === "superadmin",
      `Provision owner fixture: ${profile.error?.code ?? "unexpected role"}`);
  }

  const cookies = new Map();
  const client = createServerClient(supabase, publishableKey, {
    cookies: {
      getAll: () => [...cookies].map(([name, value]) => ({ name, value })),
      setAll: changes => changes.forEach(({ name, value }) => cookies.set(name, value)),
    },
  });
  const session = await client.auth.signInWithPassword({ email, password });
  assert.ok(!session.error && session.data.session, `Sign in ${name}: ${session.error?.code}`);
  assert.ok(cookies.size, `Write ${name} session cookies`);
  return cookies;
}

async function request(path, cookies = new Map(), method = "GET") {
  const cookie = [...cookies].map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join("; ");
  const response = await fetch(app + path, {
    method,
    headers: { cookie, origin: app },
    redirect: "manual",
    signal: AbortSignal.timeout(20000),
  });
  for (const header of response.headers.getSetCookie()) {
    const pair = header.split(";", 1)[0];
    const separator = pair.indexOf("=");
    const name = pair.slice(0, separator);
    const value = decodeURIComponent(pair.slice(separator + 1));
    if (value) cookies.set(name, value);
    else cookies.delete(name);
  }
  return response;
}

async function expectRedirect(path, target, cookies, method) {
  const response = await request(path, cookies, method);
  assert.ok([303, 307, 308].includes(response.status), `${path} redirect: ${response.status}`);
  assert.equal(new URL(response.headers.get("location"), app).href, new URL(target, app).href);
  await response.body?.cancel();
}

async function expectPage(path, heading, cookies) {
  const response = await request(path, cookies);
  assert.equal(response.status, 200, path);
  assert.match(await response.text(), heading, path);
}

await expectRedirect("/admin", "/logga-in?next=/admin");
await expectRedirect("/mina-sidor", "/logga-in?next=/mina-sidor");

const applicant = await createAccount("Sokande");
await expectPage("/mina-sidor", /<h1[^>]*>Hej (?:<!-- -->)?Sokande/, applicant);
await expectRedirect("/admin", "/mina-sidor", applicant);

const owner = await createAccount("Agare", true);
await expectPage("/admin", /<h1[^>]*>Dashboard<\/h1>/, owner);
await expectPage("/admin/hyresgaster?q=Agare", /<h1[^>]*>Hyresgäster &amp; personer<\/h1>/, owner);
await expectRedirect("/mina-sidor", "/admin", owner);
await expectRedirect("/api/auth/logout", "/", owner, "POST");
await expectRedirect("/admin", "/logga-in?next=/admin", owner);

console.log("Auth E2E passed: anonymous, applicant, owner and logout");

const quotaSubject = randomUUID();

async function signingQuotaAttempt(subject) {
  const { data, error } = await admin.rpc("consume_rate_limit", {
    p_scope: "signing_otp_issue",
    p_subject: subject,
    p_limit: 5,
    p_window_seconds: 600,
  });
  assert.equal(error, null, "Consume the signing issue quota");
  assert.equal(typeof data?.allowed, "boolean");
  return data.allowed;
}

const concurrentQuota = await Promise.all(Array.from({ length: 12 }, () => signingQuotaAttempt(quotaSubject)));
assert.equal(concurrentQuota.filter(Boolean).length, 5, "Parallel requests share exactly five signing issues");
assert.equal(await signingQuotaAttempt(quotaSubject), false, "The exhausted quota stays exhausted");
assert.equal(await signingQuotaAttempt(randomUUID()), true, "Another person has a separate quota");
console.log("Signing quota E2E passed: parallel issue requests share the per-person allowance");
