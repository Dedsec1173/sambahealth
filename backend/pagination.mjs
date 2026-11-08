/**
 * Cursor pagination for list routes (Phase 2 / P1-02).
 *
 * Cursors carry the last item id, not an offset: inserts at the top of the
 * list cannot make the next page repeat or skip a row. Callers must sort the
 * list before calling paginateItems().
 */
export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 200;

export function encodeCursor(value) {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

export function decodeCursor(value) {
  if (!value) return null;
  try {
    const parsed = JSON.parse(Buffer.from(String(value), "base64url").toString("utf8"));
    if (parsed && typeof parsed === "object" && parsed.id != null) return parsed;
  } catch {
    // An invalid cursor is treated as the first page, not a 500.
  }
  return null;
}

export function paginateItems(items, { limit, cursor } = {}) {
  const list = Array.isArray(items) ? items : [];
  const parsedLimit = Number(limit);
  const size = Number.isFinite(parsedLimit) && parsedLimit > 0
    ? Math.min(MAX_PAGE_SIZE, Math.floor(parsedLimit))
    : DEFAULT_PAGE_SIZE;
  const decoded = decodeCursor(cursor);
  let start = 0;
  if (decoded) {
    const index = list.findIndex((item) => String(item?.id ?? "") === String(decoded.id));
    if (index >= 0) start = index + 1;
  }
  const page = list.slice(start, start + size);
  const hasMore = start + page.length < list.length;
  const nextCursor = hasMore && page.length
    ? encodeCursor({ id: page[page.length - 1]?.id ?? "" })
    : null;
  return { items: page, nextCursor, limit: size };
}

/** Only paginate when the caller asked for it, preserving old whole-list clients. */
export function parsePageRequest(url) {
  const requested = url?.searchParams?.has("limit") || url?.searchParams?.has("cursor");
  return {
    requested,
    limit: url?.searchParams?.get("limit") || undefined,
    cursor: url?.searchParams?.get("cursor") || "",
  };
}
