"use client";
import Form from "next/form";
import type { ComponentProps } from "react";

/** Bookmarkable GET filters reuse the app shell and keep the current scroll position. */
export function QueryForm({ action = "", scroll = false, ...props }: Omit<ComponentProps<typeof Form>, "action"> & { action?: string }) {
  return <Form action={action} scroll={scroll} {...props}/>;
}
