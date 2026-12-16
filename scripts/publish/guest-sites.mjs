/**
 * A small client for the public guest-sites REST API that `publish` uses:
 * create a site, begin an upload, send the two archives (whole, or in parts
 * when large), complete, publish and read status. Built on Node's own fetch,
 * so it needs no package. Capabilities travel only in the X-Guest-Capability
 * header and are never written to a log line or an error message.
 */

import crypto from "node:crypto";

/** Archives larger than this go up in parts of this size. */
export const PART_BYTES = 16 * 1024 * 1024;
/** The server takes at most this many parts per archive. */
export const MAX_PARTS = 64;
/** When a 429 names no wait, wait one rate window. */
export const DEFAULT_RETRY_AFTER_S = 60;
/** The longest a 429 may ask us to wait before we give up instead. */
export const MAX_RETRY_AFTER_S = 15 * 60;
/**
 * A server short on memory answers complete and publish with 429
 * guest_work_capacity and changes nothing, so the same call is asked again,
 * backing off, for at most this long in all.
 */
export const CAPACITY_WAIT_MAX_S = 5 * 60;
const CAPACITY_BACKOFF_S = [5, 10, 20, 40, 60];

const JSON_TIMEOUT_MS = 60_000;
const UPLOAD_TIMEOUT_MS = 10 * 60_000;

export class GuestApiError extends Error {
  /**
   * @param {string} message safe to print: never holds a capability
   * @param {{status?: number, code?: string, detail?: unknown, retryAfterS?: number|null}} info
   */
  constructor(
    message,
    { status = 0, code = "", detail = null, retryAfterS = null } = {},
  ) {
    super(message);
    this.name = "GuestApiError";
    this.status = status;
    this.code = code;
    this.detail = detail;
    this.retryAfterS = retryAfterS;
  }
}

function sha256(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function retryAfterSeconds(response, body) {
  const fromBody = Number(body?.retry_after_seconds);
  if (Number.isFinite(fromBody) && fromBody > 0) return Math.ceil(fromBody);
  const header = response.headers.get("retry-after");
  if (header) {
    const seconds = Number(header);
    if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds);
    const at = Date.parse(header);
    if (Number.isFinite(at))
      return Math.max(0, Math.ceil((at - Date.now()) / 1000));
  }
  return null;
}

/**
 * @param {{
 *   api: string,
 *   fetch?: typeof fetch,
 *   sleep?: (ms: number) => Promise<void>,
 *   log?: (line: string) => void,
 *   partBytes?: number,
 * }} options
 */
export function guestSitesClient({
  api,
  fetch: fetchImpl = globalThis.fetch,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  log = () => {},
  partBytes = PART_BYTES,
}) {
  const base = String(api).replace(/\/+$/, "");

  async function once(
    method,
    suffix,
    { json, body, capability, headers = {}, timeoutMs },
  ) {
    const sendHeaders = { Accept: "application/json", ...headers };
    if (capability) sendHeaders["X-Guest-Capability"] = capability;
    let payload = body;
    if (json !== undefined) {
      sendHeaders["Content-Type"] = "application/json";
      payload = JSON.stringify(json);
    }
    let response;
    try {
      response = await fetchImpl(`${base}${suffix}`, {
        method,
        headers: sendHeaders,
        body: payload,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const reason =
        error?.name === "TimeoutError"
          ? `no answer within ${Math.round(timeoutMs / 1000)} s`
          : (error?.cause?.code ?? error?.message ?? "connection failed");
      throw new GuestApiError(
        `Could not reach ${new URL(base).host} (${reason})`,
        {
          code: "network",
        },
      );
    }
    const text = await response.text();
    let parsed = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    return { response, parsed, text };
  }

  /** One request; a 429 waits the advertised time once, then tries again. */
  async function request(method, suffix, options = {}) {
    const timeoutMs = options.timeoutMs ?? JSON_TIMEOUT_MS;
    let waited = false;
    let capacityWaitedS = 0;
    let capacityTries = 0;
    for (;;) {
      const { response, parsed, text } = await once(method, suffix, {
        ...options,
        timeoutMs,
      });
      if (response.ok) return parsed ?? {};
      const code =
        (typeof parsed?.code === "string" && parsed.code) ||
        (typeof parsed?.reason === "string" && parsed.reason) ||
        "";
      const detail = parsed?.detail ?? text.slice(0, 300);
      const retryAfterS =
        response.status === 429 ? retryAfterSeconds(response, parsed) : null;
      if (
        response.status === 429 &&
        code === "guest_work_capacity" &&
        options.capacityRetry
      ) {
        const wait =
          retryAfterS ??
          CAPACITY_BACKOFF_S[
            Math.min(capacityTries, CAPACITY_BACKOFF_S.length - 1)
          ];
        if (capacityWaitedS + wait <= CAPACITY_WAIT_MAX_S) {
          capacityTries += 1;
          capacityWaitedS += wait;
          log(
            `publish: the server is short on room for this step; waiting ${wait} s, then asking again.`,
          );
          await sleep(wait * 1000);
          continue;
        }
      } else if (response.status === 429 && !waited) {
        const wait = retryAfterS ?? DEFAULT_RETRY_AFTER_S;
        if (wait <= MAX_RETRY_AFTER_S) {
          waited = true;
          log(
            `publish: the server asked to slow down; waiting ${wait} s, then trying once more.`,
          );
          await sleep(wait * 1000);
          continue;
        }
      }
      const said = typeof detail === "string" && detail ? `: ${detail}` : "";
      throw new GuestApiError(
        `${method} ${suffix.replace(/\/[0-9a-f-]{36}/gi, "/…")} answered ${response.status}${code ? ` ${code}` : ""}${said}`,
        { status: response.status, code, detail, retryAfterS },
      );
    }
  }

  /**
   * Creates a site, or recovers the one an earlier call with the same
   * operation id and retry secret made. A server that does not know
   * `retry_secret` yet refuses the field itself with 422; then the same
   * request goes once more without it (recovery from the same network only).
   */
  async function create({ operationId, retrySecret, ownerEmail }) {
    const json = { operation_id: operationId };
    if (ownerEmail) json.owner_email = ownerEmail;
    try {
      const site = await request("POST", "", {
        json: retrySecret ? { ...json, retry_secret: retrySecret } : json,
      });
      return { site, retrySecretAccepted: Boolean(retrySecret) };
    } catch (error) {
      const refusedField =
        retrySecret &&
        error instanceof GuestApiError &&
        error.status === 422 &&
        JSON.stringify(error.detail ?? "").includes("retry_secret");
      if (!refusedField) throw error;
      const site = await request("POST", "", { json });
      return { site, retrySecretAccepted: false };
    }
  }

  const status = (siteId, capability) =>
    request("GET", `/${siteId}`, { capability });

  const beginUpload = (siteId, capability, payload) =>
    request("POST", `/${siteId}/uploads`, { capability, json: payload });

  /**
   * Sends one archive: a single PUT when it fits in one part, else parts of
   * `partBytes` numbered from 1 with each part's SHA-256 in X-Part-Sha256.
   * A server without the part route (404 or 405 on part 1) gets one PUT.
   * @returns {Promise<{parts: number}>}
   */
  async function sendArchive(siteId, capability, uploadId, kind, bytes) {
    const whole = `/${siteId}/uploads/${uploadId}/${kind}`;
    const single = async () => {
      await request("PUT", whole, {
        capability,
        body: bytes,
        headers: { "Content-Type": "application/zip" },
        timeoutMs: UPLOAD_TIMEOUT_MS,
      });
      return { parts: 1 };
    };
    if (bytes.length <= partBytes) return single();
    const count = Math.ceil(bytes.length / partBytes);
    if (count > MAX_PARTS)
      throw new GuestApiError(
        `The ${kind} archive needs ${count} parts; the server takes at most ${MAX_PARTS}`,
        { code: "too_many_parts" },
      );
    for (let n = 1; n <= count; n += 1) {
      const part = bytes.subarray((n - 1) * partBytes, n * partBytes);
      const sendPart = () =>
        request("PUT", `${whole}/parts/${n}`, {
          capability,
          body: part,
          headers: {
            "Content-Type": "application/octet-stream",
            "X-Part-Sha256": sha256(part),
          },
          timeoutMs: UPLOAD_TIMEOUT_MS,
        });
      try {
        try {
          await sendPart();
        } catch (error) {
          // The server could not store it: the same part goes again, once.
          if (
            !(error instanceof GuestApiError) ||
            error.code !== "guest_storage_failed"
          )
            throw error;
          log(
            `publish: part ${n} of the ${kind} archive did not store; sending it again.`,
          );
          await sendPart();
        }
      } catch (error) {
        if (
          n === 1 &&
          error instanceof GuestApiError &&
          (error.status === 404 || error.status === 405) &&
          !error.code
        )
          return single();
        throw error;
      }
    }
    return { parts: count };
  }

  const complete = (siteId, capability, uploadId, payload) =>
    request("POST", `/${siteId}/uploads/${uploadId}/complete`, {
      capability,
      json: payload,
      // The server stores the whole release before it answers.
      timeoutMs: UPLOAD_TIMEOUT_MS,
      capacityRetry: true,
    });

  const publishRelease = (siteId, capability, payload) =>
    request("POST", `/${siteId}/publish`, {
      capability,
      json: payload,
      capacityRetry: true,
    });

  return {
    create,
    status,
    beginUpload,
    sendArchive,
    complete,
    publish: publishRelease,
  };
}
