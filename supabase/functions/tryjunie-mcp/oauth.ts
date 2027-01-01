import { handle } from "./handler.ts";

const issuer = "https://tryjunie.vercel.app";
const audience = issuer + "/mcp";
const client = "tryjunie-chatgpt";
const scope = "tasks:manage";
const redirect = "https://chatgpt.com/connector_platform_oauth_redirect";
const metadata = issuer + "/.well-known/oauth-protected-resource/mcp";
const encode = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_")
    .replace(/=+$/, "");
const secret = () => encode(crypto.getRandomValues(new Uint8Array(32)));
export const digest = async (value: string) =>
  encode(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
    ),
  );
const json = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", "Pragma": "no-cache" },
  });
const fail = (error = "invalid_request", status = 400) =>
  json({ error }, status);
const unique = (q: URLSearchParams) =>
  [...q.keys()].length === new Set(q.keys()).size;
const credential = /^[a-zA-Z0-9_-]{43}$/;

export async function route(
  req: Request,
  base: string,
  key: string,
  send = fetch,
) {
  const path = new URL(req.url).pathname.split("/tryjunie-mcp").pop();
  if (!path || path === "/") return handle(req, base, key, send);
  if (req.method === "GET" && path === "/resource") {
    return json({
      resource: audience,
      authorization_servers: [issuer],
      scopes_supported: [scope],
      bearer_methods_supported: ["header"],
    });
  }
  if (req.method === "GET" && path === "/issuer") {
    return json({
      issuer,
      authorization_endpoint: issuer + "/oauth/authorize",
      token_endpoint: issuer + "/oauth/token",
      authorization_response_iss_parameter_supported: true,
      token_endpoint_auth_methods_supported: ["none"],
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      scopes_supported: [scope],
    });
  }
  const rpc = async (op: string, params: Record<string, unknown>) => {
    const res = await send(base + "/rest/v1/rpc/mcp_oauth", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(12000),
      headers: {
        apikey: key,
        authorization: "Bearer " + key,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        p_op: op,
        p: { ...params, client, audience, scope },
      }),
    });
    if (!res.ok) throw Error("RPC unavailable");
    return res;
  };
  try {
    if (path === "/mcp") {
      const token = /^Bearer tj_at_([A-Za-z0-9_-]{43})$/i.exec(
        req.headers.get("authorization") ?? "",
      );
      const challenge = () =>
        new Response(null, {
          status: 401,
          headers: {
            "WWW-Authenticate":
              `Bearer resource_metadata="${metadata}", scope="${scope}"${
                token ? ', error="invalid_token"' : ""
              }`,
            "Cache-Control": "no-store",
          },
        });
      if (!token) return challenge();
      if (req.method !== "POST") {
        return new Response(null, { status: 405, headers: { Allow: "POST" } });
      }
      const hash = await digest(token[1]);
      if (!(await (await rpc("authorize", { hash })).json()).authorized) {
        return challenge();
      }
      return handle(
        req,
        base,
        key,
        send,
        (op, args) => rpc(op, { hash, args }),
      );
    }
    if (req.method !== "POST" || !["/consent", "/token"].includes(path ?? "")) {
      return fail("not_found", 404);
    }
    if (
      req.headers.get("content-type")?.split(";")[0].trim() !==
        "application/x-www-form-urlencoded"
    ) return fail();
    const reader = req.body?.getReader();
    if (!reader) return fail();
    let size = 0, raw = "";
    const decoder = new TextDecoder();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if ((size += value.length) > 16384) {
        await reader.cancel();
        return fail();
      }
      raw += decoder.decode(value, { stream: true });
    }
    const q = new URLSearchParams(raw + decoder.decode());
    if (!unique(q)) return fail();
    const get = (k: string) => q.get(k) ?? "";
    if (path === "/consent") {
      if (req.headers.get("origin") !== issuer) {
        return fail("access_denied", 403);
      }
      const auth = req.headers.get("authorization") ?? "";
      if (!/^Bearer [\w.-]+$/.test(auth)) return fail("access_denied", 401);
      const res = await send(base + "/auth/v1/user", {
        headers: { apikey: key, authorization: auth },
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return fail("access_denied", 401);
      const user = await res.json();
      if (
        !user.id || user.id !== get("account") || user.is_anonymous ||
        user.role !== "authenticated"
      ) return fail("access_denied", 403);
      const owner = user.id;
      if (get("decision") === "disconnect") {
        await rpc("disconnect", { owner });
        return json({ ok: true });
      }
      const state = get("state"), challenge = get("code_challenge");
      if (
        get("client_id") !== client || get("redirect_uri") !== redirect ||
        get("response_type") !== "code" ||
        !state || get("resource") !== audience || get("scope") !== scope ||
        get("code_challenge_method") !== "S256" || !credential.test(challenge)
      ) return fail();
      const dest = new URL(redirect);
      dest.searchParams.set("state", state);
      dest.searchParams.set("iss", issuer);
      switch (get("decision")) {
        case "preview":
          return json({ ok: true });
        case "deny":
          dest.searchParams.set("error", "access_denied");
          break;
        case "allow": {
          const code = secret();
          await rpc("issue", {
            owner,
            redirect,
            challenge,
            hash: await digest(code),
          });
          dest.searchParams.set("code", code);
          break;
        }
        default:
          return fail();
      }
      return json({ redirect: dest.href });
    }
    if (
      req.headers.has("authorization") || q.has("client_secret") ||
      get("client_id") !== client
    ) return fail("invalid_client");
    const grant = get("grant_type");
    if (grant !== "authorization_code" && grant !== "refresh_token") {
      return fail("unsupported_grant_type");
    }
    if (
      get("resource") !== audience &&
      !(grant === "refresh_token" && !q.has("resource"))
    ) return fail("invalid_target");
    if (q.has("scope") && get("scope") !== scope) return fail("invalid_scope");
    const verifier = get("code_verifier");
    if (
      grant === "authorization_code" &&
      (get("redirect_uri") !== redirect ||
        !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier))
    ) return fail("invalid_grant");
    const input = grant === "authorization_code"
      ? get("code")
      : /^tj_rt_([\w-]{43})$/.exec(get("refresh_token"))?.[1];
    if (!input || !credential.test(input)) return fail("invalid_grant");
    const access = secret(), refresh = secret();
    const result = await rpc(grant, {
      hash: await digest(input),
      redirect,
      challenge: await digest(verifier),
      access: await digest(access),
      refresh: await digest(refresh),
    });
    if (!(await result.json()).authorized) return fail("invalid_grant");
    return json({
      access_token: "tj_at_" + access,
      refresh_token: "tj_rt_" + refresh,
      scope,
      token_type: "Bearer",
      expires_in: 900,
    });
  } catch {
    return fail("temporarily_unavailable", 503);
  }
}
