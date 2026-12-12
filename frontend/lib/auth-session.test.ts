import assert from "node:assert/strict";
import test from "node:test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { authStorageKey, isJwt, sessionFromGrant, supabaseAuthHeaders, type StoredSession } from "./auth-session.ts";
import { clientSession } from "./server/supabase-auth.ts";

function memoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  };
}

function jwt(payload: Record<string, unknown>): string {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "HS256", typ: "JWT" })}.${encode(payload)}.${encode({ sig: "test" })}`;
}

const projectUrl = "https://exampleproject.supabase.co";

test("a client session does not include the anon key", () => {
  const session = sessionFromGrant({
    access_token: jwt({ sub: "user-1" }),
    refresh_token: "refresh-token",
    expires_in: 3600,
    user: { id: "user-1", email: "wexxx@me.com" },
  });
  assert.ok(session);
  const body = clientSession(session);
  const keys = Object.keys(body);
  assert.deepEqual(keys, ["access_token", "refresh_token", "expires_in", "expires_at", "token_type", "user"]);
  assert.equal(JSON.stringify(body).includes("anonKey"), false);
});

test("publishable key is not sent as a bearer token", () => {
  const headers = supabaseAuthHeaders("sb_publishable_example");
  assert.equal(headers.apikey, "sb_publishable_example");
  assert.equal("Authorization" in headers, false);
  assert.equal(isJwt("sb_publishable_example"), false);
});

test("legacy anon JWT is still sent as a bearer token", () => {
  const anon = jwt({ role: "anon" });
  const headers = supabaseAuthHeaders(anon);
  assert.equal(headers.Authorization, `Bearer ${anon}`);
});

test("storage key matches the supabase-js project ref", () => {
  assert.equal(authStorageKey(projectUrl), "sb-exampleproject-auth-token");
});

test("a saved grant session is readable without calling Supabase", async () => {
  const session = sessionFromGrant(
    {
      access_token: jwt({ exp: Math.floor(Date.now() / 1000) + 3600, sub: "user-1" }),
      refresh_token: "refresh-token",
      expires_in: 3600,
      user: { id: "user-1", email: "wexxx@me.com" },
    },
    Math.floor(Date.now() / 1000),
  );
  assert.ok(session);
  const storage = memoryStorage();
  storage.setItem(authStorageKey(projectUrl), JSON.stringify(session));
  let calls = 0;
  const client = createClient(projectUrl, "sb_publishable_example", {
    global: {
      fetch: async () => {
        calls += 1;
        return new Response("{}", { status: 500 });
      },
    },
    auth: {
      storage,
      persistSession: true,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  const { data, error } = await client.auth.getSession();
  assert.equal(error, null);
  assert.equal(data.session?.user.email, "wexxx@me.com");
  assert.equal(calls, 0);
});

test("setSession fails when the follow-up user request is rejected", async () => {
  const storage = memoryStorage();
  const client: SupabaseClient = createClient(projectUrl, "sb_publishable_example", {
    global: {
      fetch: async () =>
        new Response(JSON.stringify({ error: "invalid_jwt", message: "Invalid JWT" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        }),
    },
    auth: {
      storage,
      persistSession: true,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  const { data, error } = await client.auth.setSession({
    access_token: jwt({ exp: Math.floor(Date.now() / 1000) + 3600, sub: "user-1" }),
    refresh_token: "refresh-token",
  });
  assert.equal(data.session, null);
  assert.ok(error);
  const saved: StoredSession | null = sessionFromGrant({
    access_token: jwt({ exp: Math.floor(Date.now() / 1000) + 3600, sub: "user-1" }),
    refresh_token: "refresh-token",
    expires_in: 3600,
    user: { id: "user-1", email: "aliaksandrbutsin@gmail.com" },
  });
  assert.ok(saved);
  assert.equal(saved.user.email, "aliaksandrbutsin@gmail.com");
});
