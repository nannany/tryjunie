import { route } from "./oauth.ts";
const base = Deno.env.get("SUPABASE_URL")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!serviceKey || !base) throw new Error("Missing Supabase environment");
Deno.serve((req) => route(req, base, serviceKey));
