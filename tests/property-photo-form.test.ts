import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { PropertyPhotoForm } from "@/components/admin/PropertyPhotoForm";

afterEach(() => { vi.unstubAllGlobals(); });

it("omits an untouched photo picker before transport but rejects a named empty photo", async () => {
  vi.stubGlobal("React", React);
  const action = vi.fn().mockResolvedValue({ status: "success" });
  const form = PropertyPhotoForm({ action, submitLabel: "Spara", children: null });
  const data = new FormData();
  data.set("yearBuilt", "1890");
  data.set("photoFile", new File([], "", { type: "application/octet-stream" }));
  await form.props.action({ status: "idle" }, data);
  expect(action).toHaveBeenCalledOnce();
  expect(data.has("photoFile")).toBe(false);
  expect(data.get("yearBuilt")).toBe("1890");
  data.set("photoFile", new File([], "tom.png", { type: "image/png" }));
  expect(await form.props.action({ status: "idle" }, data)).toMatchObject({ status: "error", message: expect.stringContaining("tomt") });
  expect(action).toHaveBeenCalledOnce();
});
