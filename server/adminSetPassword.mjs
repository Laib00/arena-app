/**
 * POST /api/admin/set-password
 * Body: { target_user_id: uuid, new_password: string }
 * Authorization: Bearer <admin_jwt>
 * Requires SUPABASE_SERVICE_ROLE_KEY (never expose to browser).
 */
import { createClient } from "@supabase/supabase-js";
import { requireAdmin } from "./adminRequire.mjs";

export async function handleAdminSetPassword(req, res, env) {
  if (req.method !== "POST") {
    res.statusCode = 405;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ error: "Method not allowed" }));
    return;
  }

  const admin = await requireAdmin(req, res, env);
  if (!admin) return;

  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) {
    res.statusCode = 500;
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        error: "SUPABASE_SERVICE_ROLE_KEY is not set on the server. Add it to .env for admin password reset.",
      })
    );
    return;
  }

  let body;
  try {
    body = await admin.readJsonBody();
  } catch {
    res.statusCode = 400;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ error: "Invalid JSON body." }));
    return;
  }

  const targetUserId = typeof body.target_user_id === "string" ? body.target_user_id.trim() : "";
  const newPassword = typeof body.new_password === "string" ? body.new_password : "";
  if (!targetUserId || newPassword.length < 6) {
    res.statusCode = 400;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ error: "target_user_id and new_password (min 6 chars) required." }));
    return;
  }

  const supabaseUrl = env.VITE_SUPABASE_URL || env.SUPABASE_URL;
  const service = createClient(supabaseUrl, serviceKey);

  const { error } = await service.auth.admin.updateUserById(targetUserId, { password: newPassword });
  if (error) {
    res.statusCode = 400;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ error: error.message }));
    return;
  }

  res.statusCode = 200;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify({ ok: true }));
}