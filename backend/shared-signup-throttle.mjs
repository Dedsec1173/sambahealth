/**
 * Signup throttle that survives more than one instance.
 *
 * The in-process throttle in `signup-throttle.mjs` is correct for a single web
 * service but multiplies by the instance count: three backends accept three
 * times `SIGNUP_LIMITS` from the same address, and every deploy forgets the
 * window. Redis (Render Key Value, or any Redis URL) gives all instances one
 * counter, which is what the load-balanced architecture needs.
 *
 * Design rules:
 * - `REDIS_URL` unset  → pure in-process throttle, no import of the client, no
 *   behaviour change for the current single-instance deployment.
 * - Redis unreachable or failing → fall back to the in-process throttle and
 *   carry on. A dead cache must not stop people creating accounts, and the
 *   per-instance limit is still better than none.
 * - The client is imported lazily and connected once, on the first request that
 *   needs it, so a missing dependency cannot break startup.
 *
 * Storage is one sorted set per address (`score` = timestamp), trimmed to the
 * hourly window on every read and written with a TTL, so keys disappear on
 * their own even if a client never comes back.
 */

import { randomUUID } from "node:crypto";
import {
  SIGNUP_LIMITS,
  createSignupThrottle,
  evaluateSignupTimes,
} from "./signup-throttle.mjs";

const KEY_PREFIX = "samba:signup:";
const CONNECT_TIMEOUT_MS = 3000;

function normalizeIp(ip) {
  const value = String(ip || "").trim();
  return value || "unknown";
}

/**
 * @param {object} options
 * @param {string} [options.redisUrl]   `REDIS_URL`; empty means memory only.
 * @param {object} [options.client]     An already-connected client (tests).
 * @param {object} [options.limits]     Override `SIGNUP_LIMITS`.
 * @param {(line: string) => void} [options.log]
 * @param {() => number} [options.now]
 */
export function createSharedSignupThrottle({
  redisUrl = "",
  client = null,
  limits = SIGNUP_LIMITS,
  log = () => {},
  now = Date.now,
} = {}) {
  const memory = createSignupThrottle({ limits });
  let redis = client;
  let mode = client ? "redis" : redisUrl ? "redis" : "memory";
  let degraded = false;
  let connecting = null;
  let warned = false;

  function fallBack(error) {
    degraded = true;
    mode = "memory";
    if (!warned) {
      warned = true;
      log(
        `[signup-throttle] Redis unavailable, using the per-instance limit: ${error?.message || error}`,
      );
    }
  }

  async function client_() {
    if (redis) return redis;
    if (degraded || !redisUrl) return null;
    if (!connecting) {
      connecting = (async () => {
        const { createClient } = await import("redis");
        const created = createClient({ url: redisUrl });
        created.on("error", (error) => fallBack(error));
        let timer;
        try {
          await Promise.race([
            created.connect(),
            new Promise((_, reject) => {
              timer = setTimeout(
                () => reject(new Error(`connect timeout after ${CONNECT_TIMEOUT_MS}ms`)),
                CONNECT_TIMEOUT_MS,
              );
            }),
          ]);
        } catch (error) {
          try {
            await created.destroy?.();
          } catch {
            /* already gone */
          }
          throw error;
        } finally {
          clearTimeout(timer);
        }
        redis = created;
        mode = "redis";
        log("[signup-throttle] sharing signup limits through Redis");
        return created;
      })().catch((error) => {
        fallBack(error);
        return null;
      });
    }
    return connecting;
  }

  async function check(ip, at = now()) {
    const key = normalizeIp(ip);
    const store = await client_();
    if (!store) return memory.check(key, at);
    try {
      const redisKey = KEY_PREFIX + key;
      await store.zRemRangeByScore(redisKey, 0, at - limits.windowMs);
      const entries = await store.zRangeWithScores(redisKey, 0, -1);
      const times = (entries || [])
        .map((entry) => Number(entry?.score))
        .filter((value) => Number.isFinite(value))
        .sort((a, b) => a - b);
      return evaluateSignupTimes(times, at, limits);
    } catch (error) {
      fallBack(error);
      return memory.check(key, at);
    }
  }

  async function record(ip, at = now()) {
    const key = normalizeIp(ip);
    const store = await client_();
    if (!store) return memory.record(key, at);
    try {
      const redisKey = KEY_PREFIX + key;
      await store.zAdd(redisKey, [{ score: at, value: `${at}:${randomUUID()}` }]);
      await store.zRemRangeByScore(redisKey, 0, at - limits.windowMs);
      await store.expire(redisKey, Math.ceil(limits.windowMs / 1000));
      return true;
    } catch (error) {
      fallBack(error);
      return memory.record(key, at);
    }
  }

  return {
    check,
    record,
    /** "redis" once shared state is live, "memory" while running per instance. */
    currentMode() {
      return mode;
    },
    async close() {
      if (!redis) return;
      const closing = redis;
      redis = null;
      try {
        await closing.quit?.();
      } catch {
        try {
          await closing.destroy?.();
        } catch {
          /* nothing left to close */
        }
      }
    },
  };
}

let singleton = null;

/** The process-wide throttle, built from `REDIS_URL` on first use. */
export function sharedSignupThrottle({ log = () => {} } = {}) {
  if (!singleton) {
    singleton = createSharedSignupThrottle({
      redisUrl: String(process.env.REDIS_URL || "").trim(),
      log,
    });
  }
  return singleton;
}

export async function closeSharedSignupThrottle() {
  if (!singleton) return;
  const closing = singleton;
  singleton = null;
  await closing.close();
}
