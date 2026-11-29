/**
 * Progressive enhancement for shared forms whose fields may be server rendered.
 * The error text is inserted beside the named control without touching its
 * value. A cleanup restores existing accessibility attributes before the next
 * result or unmount. No submitted values are stored here.
 */
export function attachFieldFeedback(form: HTMLFormElement, errors: Record<string, string[]> = {}) {
  const cleanups: (() => void)[] = [];
  for (const [name, messages] of Object.entries(errors)) {
    const controls = Array.from(form.elements).filter((element): element is HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement =>
      element instanceof HTMLElement && "name" in element && element.name === name &&
      (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) &&
      !(element instanceof HTMLInputElement && element.type === "hidden"));
    if (!controls.length || !messages.length) continue;
    const target = controls[controls.length - 1];
    const error = document.createElement("p");
    error.id = `${form.id || "admin-form"}-field-error-${crypto.randomUUID()}`;
    error.className = "mt-1 text-sm font-medium text-red-800";
    error.textContent = messages.join(" ");
    target.insertAdjacentElement("afterend", error);
    const restore = controls.map(control => {
      const invalid = control.getAttribute("aria-invalid");
      const describedBy = control.getAttribute("aria-describedby");
      control.setAttribute("aria-invalid", "true");
      control.setAttribute("aria-describedby", [describedBy, error.id].filter(Boolean).join(" "));
      return () => {
        if (invalid === null) control.removeAttribute("aria-invalid"); else control.setAttribute("aria-invalid", invalid);
        if (describedBy === null) control.removeAttribute("aria-describedby"); else control.setAttribute("aria-describedby", describedBy);
      };
    });
    let removed = false;
    const cleanup = () => {
      if (removed) return;
      removed = true;
      error.remove();
      restore.forEach(reset => reset());
      controls.forEach(control => { control.removeEventListener("input", cleanup); control.removeEventListener("change", cleanup); });
    };
    controls.forEach(control => { control.addEventListener("input", cleanup); control.addEventListener("change", cleanup); });
    cleanups.push(cleanup);
  }
  return () => cleanups.forEach(cleanup => cleanup());
}
