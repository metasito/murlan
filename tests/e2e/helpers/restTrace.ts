// A CDP trace of the page, for what a table at rest asks of Chrome: which frames it draws and which animations the compositor refused.
import type { CDPSession, Page } from "@playwright/test";

export interface TraceEvent {
  name: string;
  ph: string;
  ts: number;
  args?: { data?: Record<string, unknown> };
}

const REST_CATEGORIES = [
  "devtools.timeline",
  "blink.animations",
  "blink.user_timing",
  "disabled-by-default-devtools.timeline",
  "disabled-by-default-devtools.timeline.frame",
].join(",");

/** Runs `during` under a trace of the page and returns the events it recorded, with the CDP session still open for `DOM.describeNode`. */
export async function traced<E = TraceEvent>(
  page: Page,
  during: () => Promise<void>,
  categories = REST_CATEGORIES
): Promise<{ events: E[]; cdp: CDPSession }> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("DOM.enable");
  const events: E[] = [];
  cdp.on("Tracing.dataCollected", (chunk) => void events.push(...(chunk.value as unknown as E[])));
  await cdp.send("Tracing.start", { categories, transferMode: "ReportEvents" });
  await during();
  const done = new Promise<void>((resolve) => cdp.once("Tracing.tracingComplete", () => resolve()));
  await cdp.send("Tracing.end");
  await done;
  return { events, cdp };
}


/** What Chrome logged for each animation that started while `open` ran, by the element it ran on, and which of them it refused the compositor. Chrome writes an `Animation` event when an animation starts, or fails to, so the trace has to cover the table opening. */
export async function compositeFailures(
  page: Page,
  open: () => Promise<void>
): Promise<{ started: Record<string, number>; failed: { name: string; target: string; flags: number }[] }> {
  const { events, cdp } = await traced(page, open);
  const started: Record<string, number> = {};
  const failed = [];
  for (const e of events.filter((e) => e.name === "Animation" && e.ph === "b")) {
    const data = e.args!.data!;
    let target = "gone";
    try {
      const { node } = await cdp.send("DOM.describeNode", { backendNodeId: Number(data.nodeId) });
      const attrs = node.attributes ?? [];
      const id = attrs[attrs.indexOf("data-testid") + 1];
      target = `${node.nodeName.toLowerCase()}${id ? `[${id}]` : ""}`;
    } catch {
      // The element a rebuilt animation ran on is gone by now.
    }
    started[target] = (started[target] ?? 0) + 1;
    if (data.compositeFailed) failed.push({ name: String(data.displayName ?? data.name ?? ""), target, flags: Number(data.compositeFailed) });
  }
  await cdp.detach();
  return { started, failed };
}
