import { createFileRoute } from "@tanstack/react-router";
import { traccarIdSchema, traccarPositionSchema } from "@/lib/traccar.shared";
import { z } from "zod";

export const Route = createFileRoute("/api/public/traccar")({ server: { handlers: {
  POST: async ({ request }) => {
    const headers = { "Cache-Control": "no-store" };
    if (!request.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded")) return new Response("Unsupported format", { status: 415, headers });
    if (Number(request.headers.get("content-length")) > 16_384) return new Response("Too large", { status: 413, headers });
    const raw = await request.text();
    if (raw.length > 16_384) return new Response("Too large", { status: 413, headers });
    const form = Object.fromEntries(new URLSearchParams(raw));
    const id = traccarIdSchema.safeParse(form.id);
    if (!id.success) return new Response("Unauthorized", { status: 401, headers });
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(id.data));
    const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: device, error: lookupError } = await supabaseAdmin.from("entregador_traccar").select("user_id").eq("token_hash", hash).eq("enabled", true).maybeSingle();
    if (lookupError) return new Response("Unavailable", { status: 503, headers });
    if (!device) return new Response("Unauthorized", { status: 401, headers });
    const notification = z.string().min(10).max(4096).safeParse(form.notificationToken);
    const pos = traccarPositionSchema.safeParse(form);
    if (form.notificationToken !== undefined ? !notification.success : !pos.success) return new Response("Invalid input", { status: 400, headers });
    const coleta = pos.success ? new Date(pos.data.timestamp * 1000) : null;
    if (coleta && !Number.isFinite(coleta.getTime())) return new Response("Invalid input", { status: 400, headers });
    const { data: ok, error } = await supabaseAdmin.rpc("traccar_receber", {
      _hash: hash,
      ...(notification.success ? { _notification: notification.data } : pos.success && coleta ? { _lat: pos.data.lat, _lng: pos.data.lon, _precisao: pos.data.accuracy, _coleta: coleta.toISOString() } : {}),
    });
    if (error) return new Response("Unavailable", { status: 503, headers });
    return new Response(ok ? "ok" : "Rejected", { status: ok ? 200 : 401, headers });
  },
} } });