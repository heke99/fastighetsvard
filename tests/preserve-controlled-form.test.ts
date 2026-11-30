import { describe, expect, it } from "vitest";
import { preserveControlledForm } from "@/lib/preserve-controlled-form";

describe("controlled form native reset boundary", () => {
  it("cancels a native reset without a React event dispatcher", () => {
    const form = new EventTarget();
    const cleanup = preserveControlledForm(form);
    const reset = new Event("reset", { cancelable: true });
    expect(form.dispatchEvent(reset)).toBe(false);
    expect(reset.defaultPrevented).toBe(true);
    cleanup?.();
  });

  it("leaves submission and validity events untouched", () => {
    const form = new EventTarget();
    const cleanup = preserveControlledForm(form);
    for (const type of ["submit", "invalid", "input", "change"]) {
      const event = new Event(type, { cancelable: true });
      expect(form.dispatchEvent(event)).toBe(true);
      expect(event.defaultPrevented).toBe(false);
    }
    cleanup?.();
  });

  it("removes only its own form's listener when the callback ref detaches", () => {
    const first = new EventTarget();
    const second = new EventTarget();
    const detachFirst = preserveControlledForm(first);
    const detachSecond = preserveControlledForm(second);
    detachFirst?.();
    expect(first.dispatchEvent(new Event("reset", { cancelable: true }))).toBe(true);
    expect(second.dispatchEvent(new Event("reset", { cancelable: true }))).toBe(false);
    detachSecond?.();
    expect(second.dispatchEvent(new Event("reset", { cancelable: true }))).toBe(true);
    expect(preserveControlledForm(null)).toBeUndefined();
  });
});

it("FAD-110: repeated native resets stay blocked throughout a failed action until unmount",()=>{const form=new EventTarget();const detach=preserveControlledForm(form);for(let n=0;n<3;n++)expect(form.dispatchEvent(new Event("reset",{cancelable:true}))).toBe(false);detach?.();expect(form.dispatchEvent(new Event("reset",{cancelable:true}))).toBe(true);});
