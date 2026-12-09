// Dieter "Ask Claude": turns a description or a food photo into diary items.
// Requires a signed-in household member (JWT verified by the platform + profile check).
// Key: ANTHROPIC_API_KEY edge secret, or row 'anthropic_api_key' in public.dieter_secrets (server-only).
import { createClient } from "npm:@supabase/supabase-js@2.49.1";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) => Response.json(b, { status, headers: CORS });

const TOOL = {
  name: "log_food",
  description: "Record each food or drink item the person ate, with estimated nutrition for the portion eaten.",
  input_schema: {
    type: "object",
    properties: {
      items: {
        type: "array",
        items: {
          type: "object",
          properties: {
            name: { type: "string", description: "Short tidy name including portion, e.g. '2 fried eggs' or 'Chicken shawarma wrap'" },
            kcal: { type: "integer", description: "Estimated calories for this portion" },
            protein: { type: "integer", description: "Estimated protein in grams for this portion" },
            meal: { type: "string", enum: ["breakfast", "lunch", "dinner", "snacks"] },
            halal_note: { type: "string", description: "Only if the item may not be halal (pork, alcohol, non-halal gelatine, wine in sauce). Otherwise empty." },
          },
          required: ["name", "kcal", "protein", "meal"],
        },
      },
      note: { type: "string", description: "One short sentence: assumptions made, or a tip. Empty if none." },
    },
    required: ["items"],
  },
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  try {
    let key = Deno.env.get("ANTHROPIC_API_KEY");
    if (!key) {
      const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
      const { data } = await admin.from("dieter_secrets").select("value").eq("key", "anthropic_api_key").maybeSingle();
      key = data?.value;
    }
    if (!key) return json({ error: "Claude isn't connected yet: the API key hasn't been added." }, 503);

    const auth = req.headers.get("Authorization") ?? "";
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: auth } },
    });
    const { data: u } = await sb.auth.getUser();
    if (!u.user) return json({ error: "Not signed in" }, 401);
    const { data: prof } = await sb.from("dieter_profiles").select("household_id").eq("user_id", u.user.id).maybeSingle();
    if (!prof?.household_id) return json({ error: "Not in a household" }, 403);

    const { text = "", image = null, mediaType = "image/jpeg", meal = "", hour = 12 } = await req.json();
    if (!String(text).trim() && !image) return json({ error: "Describe what you ate or add a photo" }, 400);
    if (image && String(image).length > 6_000_000) return json({ error: "Photo too large" }, 413);

    const content: unknown[] = [];
    if (image) content.push({ type: "image", source: { type: "base64", media_type: mediaType, data: image } });
    content.push({
      type: "text",
      text:
        `Log what I ate. ${text ? `My description: "${String(text).slice(0, 600)}".` : "Use the photo."}` +
        ` ${meal ? `It was ${meal}.` : `Local time is about ${hour}:00, so pick the meal accordingly unless I say otherwise.`}` +
        " Split into separate items (one per distinct food or drink). Estimate realistic portions as seen or described, " +
        "using typical UK/Ireland values. If a photo, estimate portion size from the plate. Keep names short.",
    });

    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: "claude-sonnet-5-5",
        max_tokens: 1024,
        system:
          "You are a nutrition logging assistant for a halal weight-loss food diary. Always respond by calling the log_food tool exactly once, with no other text. Be accurate and conservative; never invent foods that weren't described or visible. If the input isn't food, call log_food with an empty items list and say so in note.",
        tools: [TOOL],
        tool_choice: { type: "auto" },
        messages: [{ role: "user", content }],
      }),
    });
    const out = await r.json();
    if (!r.ok) {
      console.error("anthropic", r.status, JSON.stringify(out).slice(0, 500));
      const msg = String(out?.error?.message ?? "");
      return json({
        error: /credit balance/i.test(msg) ? "Claude is out of credit: top up at console.anthropic.com → Plans & Billing"
          : r.status === 401 ? "Claude's API key isn't valid"
          : r.status === 429 ? "Claude is busy, try again in a minute" : "Claude couldn't process that",
      }, 502);
    }
    const tool = (out.content ?? []).find((c: { type: string }) => c.type === "tool_use");
    let res = tool?.input;
    if (!res) {
      // fallback: model answered in text; pull the first JSON object out of it
      const txt = (out.content ?? []).filter((c: { type: string }) => c.type === "text").map((c: { text: string }) => c.text).join("\n");
      const m = txt.match(/\{[\s\S]*\}/);
      try { res = m ? JSON.parse(m[0]) : null; } catch { res = null; }
      if (!res) res = { items: [], note: "Claude couldn't read that. Try describing it differently." };
    }
    res.items = (res.items ?? []).slice(0, 12).map((i: Record<string, unknown>) => ({
      name: String(i.name ?? "").slice(0, 120),
      kcal: Math.max(0, Math.min(5000, Math.round(Number(i.kcal) || 0))),
      protein: Math.max(0, Math.min(400, Math.round(Number(i.protein) || 0))),
      meal: ["breakfast", "lunch", "dinner", "snacks"].includes(String(i.meal)) ? i.meal : "snacks",
      // keep only real warnings, not "eggs are halal"
      halal_note: /\b(is|are) (halal|fine)\b|^none$|^n\/a$/i.test(String(i.halal_note ?? "").trim()) ? "" : String(i.halal_note ?? "").slice(0, 160),
    }));
    return json(res);
  } catch (e) {
    console.error(e);
    return json({ error: "Something went wrong" }, 500);
  }
});
