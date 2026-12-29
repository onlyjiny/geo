import "server-only";

/** Ask Honeyb whether it accepts a key. Listing tasks is free and starts nothing. */
export async function checkHoneybKey(key: string): Promise<"ok" | "refused" | "unknown"> {
  try {
    const r = await fetch("https://app.honeyb.ai/api/platform/v1/tasks?pageSize=1", {
      headers: { Authorization: `Bearer ${key}` }, cache: "no-store", signal: AbortSignal.timeout(10_000),
    });
    return r.ok ? "ok" : r.status === 401 ? "refused" : "unknown";
  } catch (e) {
    // A key with characters that cannot be sent in a header is wrong, not a connection problem.
    return e instanceof TypeError && /header|ByteString/i.test(String(e.message)) ? "refused" : "unknown";
  }
}
