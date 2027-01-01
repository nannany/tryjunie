import { handle } from "./handler.ts";
const base = Deno.env.get("SUPABASE_URL")!;
Deno.serve((req) => handle(req, base));
