/**
 * fetch() wrapper that survives Cursor's HTTP proxy sandbox.
 * Node fetch ignores HTTPS_PROXY unless NODE_USE_ENV_PROXY=1 at process start;
 * curl honors the proxy, so we fall back to it on DNS/connect failures.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

function headersToObject(headers) {
  if (!headers) return {};
  if (headers instanceof Headers) return Object.fromEntries(headers.entries());
  return { ...headers };
}

async function curlFetch(url, options = {}) {
  const method = (options.method || "GET").toUpperCase();
  const headers = headersToObject(options.headers);
  const args = ["-sS", "-X", method, url, "--max-time", "60", "-w", "\n%{http_code}"];

  for (const [k, v] of Object.entries(headers)) {
    if (v == null) continue;
    args.push("-H", `${k}: ${v}`);
  }
  if (options.body != null) {
    args.push("--data-binary", String(options.body));
  }

  const { stdout } = await execFileAsync("curl", args, {
    maxBuffer: 20 * 1024 * 1024,
    env: process.env,
  });
  const nl = stdout.lastIndexOf("\n");
  const body = nl >= 0 ? stdout.slice(0, nl) : stdout;
  const status = Number(nl >= 0 ? stdout.slice(nl + 1) : "200") || 500;

  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return body ? JSON.parse(body) : {};
    },
    async text() {
      return body;
    },
  };
}

function isNetworkFailure(err) {
  const code = err?.cause?.code || err?.code || "";
  const msg = String(err?.cause?.message || err?.message || err || "");
  return (
    code === "ENOTFOUND" ||
    code === "ECONNREFUSED" ||
    code === "ECONNRESET" ||
    /fetch failed|ENOTFOUND|ECONNREFUSED|getaddrinfo/i.test(msg)
  );
}

export async function outboundFetch(url, options) {
  try {
    return await fetch(url, options);
  } catch (err) {
    if (!isNetworkFailure(err)) throw err;
    return curlFetch(url, options);
  }
}
