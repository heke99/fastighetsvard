import type { ReactElement } from "react";
import { renderToReadableStream } from "react-dom/server";

/** Wait for streamed portal sections and surface server render errors. */
export async function renderPortal(page: ReactElement) {
  const errors: unknown[] = [];
  const stream = await renderToReadableStream(page, { onError: error => { errors.push(error); } });
  await stream.allReady;
  const html = await new Response(stream).text();
  if (errors.length) throw errors[0];
  return html.replaceAll("<!-- -->", ""); // React hydration separators between adjacent text nodes
}
