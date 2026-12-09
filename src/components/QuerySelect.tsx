"use client";

import { useState, type ComponentPropsWithoutRef } from "react";

type Props = Omit<ComponentPropsWithoutRef<"select">, "defaultValue" | "value" | "onChange" | "multiple"> & {
  initialValue: string;
};

/** Allows a draft choice within a form keyed by the active search filters. */
export function QuerySelect({ initialValue, ...props }: Props) {
  const [value, setValue] = useState(initialValue);
  return <select {...props} autoComplete="off" value={value}
    onChange={event => setValue(event.target.value)} />;
}
