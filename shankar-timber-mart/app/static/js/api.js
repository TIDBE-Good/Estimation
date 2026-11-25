// JSON API client with CSRF handling and friendly errors.
let csrf = "";

export class ApiError extends Error {
  constructor(message, status, field, code) {
    super(message);
    this.status = status; this.field = field; this.code = code;
  }
}

export function setCsrf(token) { csrf = token || csrf; }

let onAuthLost = () => {};
export function onUnauthorized(fn) { onAuthLost = fn; }

async function request(method, url, body, retry = true) {
  const opts = { method, credentials: "same-origin", headers: { Accept: "application/json" } };
  if (method !== "GET") {
    opts.headers["X-CSRF-Token"] = csrf;
    opts.headers["Content-Type"] = "application/json";
    opts.body = JSON.stringify(body ?? {});
  }
  let res;
  try {
    res = await fetch(url, opts);
  } catch (e) {
    throw new ApiError("Cannot reach the server. Check the network / Wi-Fi and try again.", 0);
  }
  let data = null;
  const ct = res.headers.get("content-type") || "";
  if (ct.includes("application/json")) data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 403 && data?.code === "csrf" && retry) {
      await refreshCsrf();
      return request(method, url, body, false);
    }
    if (res.status === 401 && data?.code === "auth") onAuthLost();
    throw new ApiError(data?.error || `Request failed (${res.status})`, res.status, data?.field, data?.code);
  }
  return data;
}

export async function refreshCsrf() {
  const r = await fetch("/api/auth/csrf", { credentials: "same-origin" });
  const d = await r.json();
  csrf = d.csrf;
  return d;
}

export const api = {
  get: (u) => request("GET", u),
  post: (u, b) => request("POST", u, b),
  put: (u, b) => request("PUT", u, b),
  patch: (u, b) => request("PATCH", u, b),
  del: (u, b) => request("DELETE", u, b),
  async upload(url, formData) {
    const res = await fetch(url, { method: "POST", body: formData, credentials: "same-origin", headers: { "X-CSRF-Token": csrf } });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(d.error || "Upload failed", res.status, d.field);
    return d;
  },
};

export function qs(params) {
  const p = new URLSearchParams();
  Object.entries(params || {}).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== "") p.set(k, v); });
  const s = p.toString();
  return s ? "?" + s : "";
}
