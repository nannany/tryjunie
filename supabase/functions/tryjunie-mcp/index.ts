import { handle } from "./handler.ts";
const base = Deno.env.get("SUPABASE_URL")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!serviceKey || !base) throw new Error("Missing Supabase environment");
Deno.serve((req) => handle(req, base, serviceKey));
