/**
 * P0-06: three-way merge for concurrent writes to the same document.
 *
 * Each Mongo document carries a `__rev` counter. A writer only updates the
 * version it read; if another instance got there first, the store re-reads the
 * document and calls `mergeDocument(base, local, remote)`.
 *
 * The merge is deliberately domain-aware instead of a blanket last-writer-wins:
 *
 *   - fields changed by only one side merge normally;
 *   - terminal statuses (revoked, cancelled, completed, paid, dead, ...) beat a
 *     stale active/pending value;
 *   - balance/points/streak/count fields apply the local delta to the remote
 *     value, so two independent increments both survive;
 *   - arrays keyed by `id` merge element-by-element, which keeps a newly added
 *     consent while a concurrent revocation of an older grant still wins;
 *   - anything else resolves to the writer that is applying now, but is
 *     reported as a conflict. The backend counts and logs the path, never the
 *     values, so a genuine collision is visible rather than silent.
 */

const MISSING = Symbol("missing");

const TERMINAL_STATUSES = new Set([
  "archived",
  "cancelled",
  "canceled",
  "completed",
  "dead",
  "declined",
  "deleted",
  "delivered",
  "dispensed",
  "ended",
  "expired",
  "failed",
  "fulfilled",
  "paid",
  "revoked",
  "sent",
]);

const COUNTER_FIELD = /^(balance|points|streak|count)$/;
const STATUS_FIELD = /(^|\.)(status|state)$/;
const LATEST_TIMESTAMP_FIELD = /(^|\.)(updatedAt|lastUsedAt|lastActivityAt|expiresAt|grantedAt|createdAt|completedAt|revokedAt)$/;

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value) && !(value instanceof Date);
}

function own(object, key) {
  return object !== MISSING && object !== null && Object.prototype.hasOwnProperty.call(object, key)
    ? object[key]
    : MISSING;
}

function lastSegment(path) {
  return String(path || "").split(".").pop().replace(/\[\d+\]$/, "");
}

export function isTerminalStatus(value) {
  return typeof value === "string" && TERMINAL_STATUSES.has(value.toLowerCase());
}

function isStatusPath(path) {
  return STATUS_FIELD.test(lastSegment(path));
}

function isCounterPath(path) {
  return COUNTER_FIELD.test(lastSegment(path));
}

function isLatestTimestampPath(path) {
  return LATEST_TIMESTAMP_FIELD.test(lastSegment(path));
}

function roundCounter(value) {
  return Number.isInteger(value) ? value : Number(value.toFixed(2));
}

function asTime(value) {
  if (value instanceof Date) return value.getTime();
  if (typeof value === "string" && value) {
    const time = Date.parse(value);
    return Number.isNaN(time) ? null : time;
  }
  return null;
}

function cloneValue(value) {
  if (value === MISSING) return value;
  if (value instanceof Date) return new Date(value.getTime());
  if (Array.isArray(value)) return value.map(cloneValue);
  if (isPlainObject(value)) {
    const out = {};
    for (const [key, item] of Object.entries(value)) out[key] = cloneValue(item);
    return out;
  }
  return value;
}

export function deepEqual(left, right) {
  if (left === right) return true;
  if (left instanceof Date || right instanceof Date) {
    return left instanceof Date && right instanceof Date && left.getTime() === right.getTime();
  }
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    return left.every((item, index) => deepEqual(item, right[index]));
  }
  if (isPlainObject(left) || isPlainObject(right)) {
    if (!isPlainObject(left) || !isPlainObject(right)) return false;
    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);
    if (leftKeys.length !== rightKeys.length) return false;
    return leftKeys.every((key) => own(right, key) !== MISSING && deepEqual(left[key], right[key]));
  }
  return false;
}

function stableIds(values) {
  return (
    values.length > 0 &&
    values.every((value) => isPlainObject(value) && typeof value.id === "string" && value.id.length > 0)
  );
}

function conflict(path, resolution, kind) {
  return { path: path || "(document)", resolution, kind };
}

function resolveLeaf(path, base, local, remote, conflicts) {
  const name = lastSegment(path);

  if (
    typeof base === "number" &&
    typeof local === "number" &&
    typeof remote === "number" &&
    isCounterPath(path)
  ) {
    conflicts.push(conflict(path, "merged-delta", "numeric"));
    return roundCounter(remote + (local - base));
  }

  if (isStatusPath(path) && typeof local === "string" && typeof remote === "string") {
    const localTerminal = isTerminalStatus(local);
    const remoteTerminal = isTerminalStatus(remote);
    if (localTerminal && !remoteTerminal) {
      conflicts.push(conflict(path, "local-terminal", "status"));
      return local;
    }
    if (remoteTerminal && !localTerminal) {
      conflicts.push(conflict(path, "remote-terminal", "status"));
      return remote;
    }
  }

  const localTime = asTime(local);
  const remoteTime = asTime(remote);
  if (isLatestTimestampPath(path) && localTime != null && remoteTime != null) {
    conflicts.push(conflict(path, localTime >= remoteTime ? "local-latest" : "remote-latest", "timestamp"));
    return localTime >= remoteTime ? local : remote;
  }

  // Neither side is obviously wrong. The caller is the write being applied now,
  // so keep it, but make the collision auditable instead of silent.
  conflicts.push(conflict(path, "local", "value"));
  return cloneValue(local);
}

function mergeArrays(base, local, remote, path, conflicts) {
  const baseArray = Array.isArray(base) ? base : [];
  // Emptying an array is a deliberate deletion, not a merge of zero elements.
  if (baseArray.length && local.length === 0) {
    conflicts.push(conflict(path, "local-delete", "array-delete"));
    return [];
  }
  if (baseArray.length && remote.length === 0) {
    conflicts.push(conflict(path, "remote-delete", "array-delete"));
    return [];
  }
  if (stableIds(baseArray) && stableIds(local) && stableIds(remote)) {
    const baseById = new Map(baseArray.map((item) => [item.id, item]));
    const localById = new Map(local.map((item) => [item.id, item]));
    const remoteById = new Map(remote.map((item) => [item.id, item]));
    const out = [];

    // Keep the remote order, merging elements both sides still have. A local
    // deletion wins over a remote edit (removing a record must not resurrect it),
    // and a remote deletion wins over a local edit for the same reason.
    for (const remoteItem of remote) {
      if (!localById.has(remoteItem.id)) {
        // A remote-only id that was not in the base is a new element; keep it.
        // If the base had it, the local writer deleted it, so it stays deleted.
        if (!baseById.has(remoteItem.id)) out.push(cloneValue(remoteItem));
        continue;
      }
      const localItem = localById.get(remoteItem.id);
      const baseItem = baseById.get(remoteItem.id);
      const merged = mergeValue(
        baseItem === undefined ? MISSING : baseItem,
        localItem,
        remoteItem,
        `${path}[${remoteItem.id}]`,
        conflicts,
      );
      if (merged !== MISSING) out.push(merged);
    }

    // Local additions that the remote writer never saw. Local-only ids that
    // existed in the base were deleted remotely, so they stay deleted.
    for (const localItem of local) {
      if (remoteById.has(localItem.id) || baseById.has(localItem.id)) continue;
      out.push(cloneValue(localItem));
    }
    for (const [id, remoteItem] of remoteById) {
      if (localById.has(id)) continue;
      const baseItem = baseById.get(id);
      if (baseItem !== undefined && !deepEqual(remoteItem, baseItem)) {
        conflicts.push(conflict(`${path}[${id}]`, "local-delete", "delete-vs-edit"));
      }
    }
    return out;
  }

  // Primitive arrays (scopes, tags) are safe to union: both additions survive.
  const out = remote.map(cloneValue);
  for (const item of local) {
    if (!out.some((existing) => deepEqual(existing, item))) out.push(cloneValue(item));
  }
  if (!deepEqual(out, remote) && !deepEqual(out, local)) {
    conflicts.push(conflict(path, "union", "array"));
  }
  return out;
}

function mergeObjects(base, local, remote, path, conflicts) {
  const out = {};
  const keys = new Set([
    ...(base === MISSING ? [] : Object.keys(base)),
    ...Object.keys(local),
    ...Object.keys(remote),
  ]);
  for (const key of keys) {
    const merged = mergeValue(
      own(base, key),
      own(local, key),
      own(remote, key),
      path ? `${path}.${key}` : key,
      conflicts,
    );
    if (merged !== MISSING) out[key] = merged;
  }
  return out;
}

function mergeValue(base, local, remote, path, conflicts) {
  if (local === MISSING) {
    if (remote === MISSING) return MISSING;
    if (base === MISSING || deepEqual(remote, base)) return MISSING;
    conflicts.push(conflict(path, "local-delete", "delete-vs-edit"));
    return MISSING;
  }
  if (remote === MISSING) {
    if (base !== MISSING && !deepEqual(local, base)) {
      // A remote delete is final: another instance removed the record while
      // this one was editing it, and resurrecting it would be surprising.
      conflicts.push(conflict(path, "remote-delete", "edit-vs-delete"));
    }
    return MISSING;
  }
  if (base !== MISSING) {
    if (deepEqual(local, base)) return cloneValue(remote);
    if (deepEqual(remote, base)) return cloneValue(local);
    if (deepEqual(local, remote)) return cloneValue(local);
  }
  if (local instanceof Date || remote instanceof Date || base instanceof Date) {
    const localTime = asTime(local);
    const remoteTime = asTime(remote);
    if (localTime != null && remoteTime != null) {
      conflicts.push(conflict(path, localTime >= remoteTime ? "local-latest" : "remote-latest", "date"));
      return new Date(Math.max(localTime, remoteTime));
    }
    return cloneValue(local);
  }
  if (Array.isArray(local) && Array.isArray(remote)) {
    return mergeArrays(base, local, remote, path, conflicts);
  }
  if (isPlainObject(local) && isPlainObject(remote)) {
    return mergeObjects(base, local, remote, path, conflicts);
  }
  return resolveLeaf(path, base, local, remote, conflicts);
}

/**
 * Merge a remote document into a local write that was based on `base`.
 *
 * @param {object} base    document the local writer last read (no `_id`/`__rev`)
 * @param {object} local   document the local writer wants to store
 * @param {object} remote  current database document (no `_id`/`__rev`)
 * @returns {{document: object, conflicts: Array<{path:string,resolution:string,kind:string}>}}
 */
export function mergeDocument(base, local, remote) {
  const conflicts = [];
  const baseDoc = isPlainObject(base) ? { ...base } : {};
  const localDoc = isPlainObject(local) ? { ...local } : {};
  const remoteDoc = isPlainObject(remote) ? { ...remote } : {};
  const id = remoteDoc._id ?? localDoc._id ?? baseDoc._id;
  delete baseDoc._id;
  delete localDoc._id;
  delete remoteDoc._id;
  const document = mergeObjects(baseDoc, localDoc, remoteDoc, "", conflicts);
  if (id != null) document._id = id;
  return { document, conflicts };
}
