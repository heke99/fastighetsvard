"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** A streamed section may arrive after the browser has already looked for the fragment. */
export function AdminSectionHeading({ id, children }: { id: string; children: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (location.hash !== "#" + id) return;
    const frame = requestAnimationFrame(() => {
      const heading = ref.current;
      if (!heading || location.hash !== "#" + id) return;
      const active = document.activeElement;
      if (active && active !== document.body && active !== document.documentElement && active !== heading) return;

      const rect = heading.getBoundingClientRect();
      const header = document.getElementById("admin-header");
      const top = header && getComputedStyle(header).position === "sticky"
        ? header.getBoundingClientRect().bottom : 0;
      if (rect.top < top + 6 || rect.bottom > window.innerHeight - 6) {
        window.scrollBy({top: rect.top - Math.max(128, top + 12), behavior: "instant"});
      }
      heading.focus({preventScroll: true});
    });
    const cancel = () => cancelAnimationFrame(frame);
    const events = ["pointerdown", "keydown", "wheel", "touchstart"];
    for (const event of events) window.addEventListener(event, cancel, {once:true, passive:true});
    return () => {
      cancel();
      for (const event of events) window.removeEventListener(event, cancel);
    };
  }, [id]);
  return <h2 id={id} ref={ref} tabIndex={-1}
    className="font-semibold text-stone-900 focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-brand-700">
    {children}
  </h2>;
}
