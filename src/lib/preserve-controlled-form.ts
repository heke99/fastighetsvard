/** Stable callback ref: React may reset forms while its delegated events are disabled. */
export function preserveControlledForm(form: EventTarget | null) {
  if (!form) return;
  const preventReset = (event: Event) => event.preventDefault();
  form.addEventListener("reset", preventReset);
  return () => form.removeEventListener("reset", preventReset);
}
