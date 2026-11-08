/**
 * Mutation tracking for the cache-first store (Phase 2 / P0-06).
 *
 * The business logic mutates plain objects. Instead of rewriting every route,
 * this module wraps the store in transparent proxies and records which document
 * changed. Mongo then upserts/deletes only that document instead of splitting
 * and fingerprinting the entire dataset on every write.
 *
 * Rules:
 *   - map collections (wallets, clinicians, otps, ...) track by map key
 *   - array collections track by the document's `id`
 *   - a structural array change (splice/sort/reverse/pop/shift/length reset)
 *     marks the whole collection; it is rare and correctness beats cleverness
 *   - nested changes inside a document (consents, logs, billing headings) mark
 *     that one document
 *
 * The JSON backend intentionally ignores these hints and keeps writing the
 * whole file, because that is the local-dev contract.
 */
import { documentId } from "./store.mjs";

const ARRAY_MUTATORS = new Set(["push", "unshift", "splice", "pop", "shift", "sort", "reverse"]);

function isTrackable(value) {
  return value !== null && typeof value === "object";
}

function isPlainObject(value) {
  if (!isTrackable(value) || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function createMutationTracker(root, descriptors) {
  const byKey = new Map(descriptors.map((descriptor) => [descriptor.key, descriptor]));
  const dirty = new Map();
  const removed = new Map();
  const proxies = new WeakMap();
  const rawByProxy = new WeakMap();
  let muted = 0;

  function markDirty(key, id) {
    if (!key || muted) return;
    const current = dirty.get(key);
    if (current === "*") return;
    if (!current) dirty.set(key, new Set([String(id)]));
    else current.add(String(id));
  }

  function markAll(key) {
    if (!key || muted) return;
    dirty.set(key, "*");
    removed.delete(key);
  }

  function markRemoved(key, id) {
    if (!key || muted) return;
    if (dirty.get(key) === "*") return;
    if (dirty.get(key)?.has(String(id))) {
      // A document removed and re-added in the same batch is an upsert.
      return;
    }
    if (!removed.has(key)) removed.set(key, new Set());
    removed.get(key).add(String(id));
  }

  function unwrap(value) {
    return rawByProxy.get(value) || value;
  }

  function idForArrayItem(descriptor, value) {
    const raw = unwrap(value);
    if (!isTrackable(raw)) return null;
    try {
      return documentId(descriptor, raw);
    } catch {
      return null;
    }
  }

  function trackSet(ownerKey, ownerId, value) {
    if (ownerId) markDirty(ownerKey, ownerId);
    else markAll(ownerKey);
    if (value === undefined) markRemoved(ownerKey, ownerId);
  }

  function wrapDoc(value, ownerKey, ownerId) {
    if (!isTrackable(value) || value instanceof Date || Buffer.isBuffer(value)) return value;
    if (proxies.has(value)) return proxies.get(value);
    const proxy = new Proxy(value, {
      get(target, prop, receiver) {
        const result = Reflect.get(target, prop, receiver);
        return wrapDoc(result, ownerKey, ownerId);
      },
      set(target, prop, next, receiver) {
        if (prop === "length" && Array.isArray(target)) {
          const length = Number(next);
          if (Number.isFinite(length) && length < target.length) markAll(ownerKey);
          return Reflect.set(target, prop, next, receiver);
        }
        trackSet(ownerKey, ownerId, next);
        return Reflect.set(target, prop, next, receiver);
      },
      deleteProperty(target, prop) {
        if (ownerId) markDirty(ownerKey, ownerId);
        else markAll(ownerKey);
        return Reflect.deleteProperty(target, prop);
      },
    });
    proxies.set(value, proxy);
    rawByProxy.set(proxy, value);
    return proxy;
  }

  function wrapArray(value, descriptor) {
    if (proxies.has(value)) return proxies.get(value);
    const proxy = new Proxy(value, {
      get(target, prop, receiver) {
        if (ARRAY_MUTATORS.has(prop)) {
          return (...args) => {
            if (prop === "push" || prop === "unshift") {
              for (const item of args) {
                const id = idForArrayItem(descriptor, item);
                if (id) markDirty(descriptor.key, id);
                else markAll(descriptor.key);
              }
            } else {
              markAll(descriptor.key);
            }
            return Array.prototype[prop].apply(proxy, args);
          };
        }
        const result = Reflect.get(target, prop, receiver);
        if (prop === "length") return result;
        if (typeof prop === "string" && /^\d+$/.test(prop)) {
          const id = idForArrayItem(descriptor, result);
          return wrapDoc(result, descriptor.key, id);
        }
        return result;
      },
      set(target, prop, next, receiver) {
        if (prop === "length") {
          const length = Number(next);
          if (Number.isFinite(length) && length < target.length) markAll(descriptor.key);
          return Reflect.set(target, prop, next, receiver);
        }
        if (typeof prop === "string" && /^\d+$/.test(prop)) {
          const id = idForArrayItem(descriptor, next);
          if (id) markDirty(descriptor.key, id);
          else markAll(descriptor.key);
        } else {
          markAll(descriptor.key);
        }
        return Reflect.set(target, prop, next, receiver);
      },
      deleteProperty(target, prop) {
        if (typeof prop === "string" && /^\d+$/.test(prop)) {
          const id = idForArrayItem(descriptor, target[prop]);
          if (id) markRemoved(descriptor.key, id);
          else markAll(descriptor.key);
        } else {
          markAll(descriptor.key);
        }
        return Reflect.deleteProperty(target, prop);
      },
    });
    proxies.set(value, proxy);
    rawByProxy.set(proxy, value);
    return proxy;
  }

  function wrapCollection(value, descriptor) {
    if (!isTrackable(value)) return value;
    if (descriptor.kind === "array") return wrapArray(value, descriptor);
    if (descriptor.kind === "map") {
      if (proxies.has(value)) return proxies.get(value);
      const proxy = new Proxy(value, {
        get(target, prop, receiver) {
          const result = Reflect.get(target, prop, receiver);
          if (typeof prop !== "string") return result;
          if (prop in target) return wrapDoc(result, descriptor.key, prop);
          return result;
        },
        set(target, prop, next, receiver) {
          if (typeof prop !== "string") return Reflect.set(target, prop, next, receiver);
          if (next === undefined || next === null) {
            markRemoved(descriptor.key, prop);
          } else {
            markDirty(descriptor.key, prop);
          }
          return Reflect.set(target, prop, next, receiver);
        },
        deleteProperty(target, prop) {
          if (typeof prop === "string") markRemoved(descriptor.key, prop);
          return Reflect.deleteProperty(target, prop);
        },
      });
      proxies.set(value, proxy);
      rawByProxy.set(proxy, value);
      return proxy;
    }
    return wrapDoc(value, descriptor.key, "billing");
  }

  const proxy = new Proxy(root, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof prop !== "string") return value;
      const descriptor = byKey.get(prop);
      if (!descriptor) return value;
      return wrapCollection(value, descriptor);
    },
    set(target, prop, next, receiver) {
      if (typeof prop === "string" && byKey.has(prop)) {
        if (next === undefined || next === null) markAll(prop);
        else markAll(prop);
      }
      return Reflect.set(target, prop, next, receiver);
    },
    deleteProperty(target, prop) {
      if (typeof prop === "string" && byKey.has(prop)) markAll(prop);
      return Reflect.deleteProperty(target, prop);
    },
  });
  proxies.set(root, proxy);
  rawByProxy.set(proxy, root);

  return {
    proxy,
    /** Run a remote/change-stream update without echoing it back to Mongo. */
    withoutTracking(fn) {
      muted += 1;
      try {
        return fn();
      } finally {
        muted -= 1;
      }
    },
    take() {
      const batch = {
        dirty: new Map(
          [...dirty.entries()].map(([key, value]) => [key, value === "*" ? "*" : new Set(value)]),
        ),
        removed: new Map([...removed.entries()].map(([key, value]) => [key, new Set(value)])),
      };
      dirty.clear();
      removed.clear();
      return batch;
    },
    peek() {
      return {
        dirty: new Map([...dirty.entries()].map(([key, value]) => [key, value === "*" ? "*" : new Set(value)])),
        removed: new Map([...removed.entries()].map(([key, value]) => [key, new Set(value)])),
      };
    },
  };
}

/** Merge a batch into a pending batch without losing document ids. */
export function mergeChanges(target, incoming) {
  if (!incoming) return target;
  for (const [key, value] of incoming.dirty || []) {
    if (value === "*") target.dirty.set(key, "*");
    else if (target.dirty.get(key) !== "*") {
      if (!target.dirty.has(key)) target.dirty.set(key, new Set());
      for (const id of value) target.dirty.get(key).add(id);
    }
  }
  for (const [key, ids] of incoming.removed || []) {
    if (target.dirty.get(key) === "*") continue;
    if (!target.removed.has(key)) target.removed.set(key, new Set());
    for (const id of ids) target.removed.get(key).add(id);
  }
  return target;
}
