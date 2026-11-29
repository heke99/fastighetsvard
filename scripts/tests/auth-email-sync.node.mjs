import assert from "node:assert/strict";
import { readFile, rm } from "node:fs/promises";
import { dirname } from "node:path";
import test from "node:test";
import { syncAuthEmailTemplates } from "../sync-auth-email-config.mjs";
import { buildAuthEmailPatch } from "../export-auth-email-config.mjs";

const base = { site_url: "https://www.faddebo.se", smtp_host: "smtp.resend.com",
  smtp_pass: "secret-must-not-be-copied", smtp_admin_email: "info@faddebo.se",
  mailer_autoconfirm: false, mailer_secure_email_change_enabled: true,
  hook_send_email_enabled: false, uri_allow_list: "https://www.faddebo.se/auth/callback" };

test("check is read-only and excludes credentials from its result", async () => {
  const calls = [];
  const result = await syncAuthEmailTemplates({ token: "test-token", fetchImpl: async (url, options) => {
    calls.push([url, options.method]); return Response.json(base);
  } });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1], "GET");
  assert.equal(result.templateCount, 13);
  assert.equal(result.verified, false);
  assert.ok(!JSON.stringify(result).includes(base.smtp_pass));
});

test("apply saves only templates, backs up only old templates and reads them back", async () => {
  const desired = buildAuthEmailPatch();
  const before = { ...base, mailer_subjects_confirmation: "Gammalt ämne" };
  const calls = [];
  const result = await syncAuthEmailTemplates({ token: "test-token", apply: true, fetchImpl: async (url, options) => {
    calls.push(options);
    assert.equal(new URL(url).hostname, "api.supabase.com");
    if (options.method === "PATCH") {
      assert.deepEqual(JSON.parse(options.body), desired);
      assert.ok(!options.body.includes(base.smtp_pass));
      return Response.json({});
    }
    return Response.json(calls.length === 1 ? before : { ...before, ...desired });
  } });
  assert.equal(result.verified, true);
  assert.deepEqual(calls.map(call => call.method), ["GET", "PATCH", "GET"]);
  assert.deepEqual(JSON.parse(await readFile(result.backupPath, "utf8")), { mailer_subjects_confirmation: "Gammalt ämne" });
  await rm(dirname(result.backupPath), { recursive: true });
});

for (const invalid of [{ ...base, site_url: "https://different.example" }, { ...base, hook_send_email_enabled: true }]) {
  test(`apply refuses ${invalid.hook_send_email_enabled ? "an active email hook" : "a different project origin"} before writing`, async () => {
    const calls = [];
    await assert.rejects(syncAuthEmailTemplates({ token: "test-token", apply: true, fetchImpl: async (_url, options) => {
      calls.push(options.method); return Response.json(invalid);
    } }));
    assert.deepEqual(calls, ["GET"]);
  });
}

test("unchanged templates are not written again", async () => {
  const calls = [];
  const result = await syncAuthEmailTemplates({ token: "test-token", apply: true, fetchImpl: async (_url, options) => {
    calls.push(options.method); return Response.json({ ...base, ...buildAuthEmailPatch() });
  } });
  assert.equal(result.verified, true);
  assert.deepEqual(calls, ["GET"]);
});

for (const failOn of ["PATCH", "read-back"]) {
  test(`an ambiguous ${failOn} failure retains recovery information without retrying`, async () => {
    const calls = [];
    let observed;
    try {
      await syncAuthEmailTemplates({ token: "test-token", apply: true, fetchImpl: async (_url, options) => {
        calls.push(options.method);
        if (options.method === "PATCH") {
          if (failOn === "PATCH") throw new TypeError("network unavailable");
          return Response.json({});
        }
        if (calls.length > 1) return new Response(null, { status: 503 });
        return Response.json({ ...base, mailer_subjects_confirmation: "Tidigare mall" });
      } });
    } catch (error) { observed = error; }
    assert.equal(observed?.code, "auth_email_apply_unverified");
    assert.match(observed.message, /kan redan ha sparats/);
    assert.match(observed.message, /--check/);
    assert.ok(observed.message.includes(observed.backupPath));
    assert.deepEqual(JSON.parse(await readFile(observed.backupPath, "utf8")), { mailer_subjects_confirmation: "Tidigare mall" });
    assert.deepEqual(calls, failOn === "PATCH" ? ["GET", "PATCH"] : ["GET", "PATCH", "GET"]);
    await rm(dirname(observed.backupPath), { recursive: true });
  });
}
