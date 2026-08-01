import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const DEFAULT_PASSWORD = "123456";

async function assertSuperAdmin(supabase: any, userId: string) {
  const { data, error } = await supabase.rpc("is_super_admin", { _user_id: userId });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Acesso negado: apenas o Master pode gerenciar depósitos.");
}

/** Lista todos os depósitos (somente Master). */
export const listarDepositos = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertSuperAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("depositos")
      .select("id, nome, slug, ativo, created_at, empresa_config(nome_fantasia)")
      .order("created_at");
    if (error) throw new Error(error.message);
    return (data ?? []) as Array<{
      id: string; 
      nome: string; 
      slug: string; 
      ativo: boolean; 
      created_at: string;
      empresa_config?: { nome_fantasia: string | null } | null;
    }>;
  });

/** Cria um depósito e, opcionalmente, o Diretor inicial (senha 123456). */
export const criarDeposito = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      nome: z.string().min(2),
      slug: z.string().regex(/^[a-z0-9-]+$/, "Slug: letras minúsculas, números e hífen"),
      diretor: z
        .object({
          nome: z.string().min(2),
          cpf: z.string().regex(/^\d{11}$/, "CPF deve ter 11 dígitos"),
        })
        .optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    await assertSuperAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: dup } = await supabaseAdmin
      .from("depositos")
      .select("id")
      .eq("slug", data.slug)
      .maybeSingle();
    if (dup) throw new Error("Já existe um depósito com esse slug.");

    const { data: novo, error } = await supabaseAdmin
      .from("depositos")
      .insert({ nome: data.nome, slug: data.slug, ativo: true })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    const depositoId = novo!.id as string;

    // Config inicial da empresa para o novo depósito
    await supabaseAdmin
      .from("empresa_config")
      .insert({ deposito_id: depositoId, nome_fantasia: data.nome } as any);

    // Vincula o Master ao novo depósito
    await supabaseAdmin
      .from("usuario_depositos")
      .upsert({ user_id: context.userId, deposito_id: depositoId } as any);

    let diretorUserId: string | null = null;
    if (data.diretor) {
      const email = `${data.diretor.cpf}@gestao.local`;
      const { data: created, error: authErr } = await supabaseAdmin.auth.admin.createUser({
        email,
        password: DEFAULT_PASSWORD,
        email_confirm: true,
        user_metadata: {
          nome: data.diretor.nome,
          cpf: data.diretor.cpf,
          role: "admin",
          must_change_password: true,
          deposito_id: depositoId,
        },
      });
      if (authErr) throw new Error(authErr.message);
      diretorUserId = created.user?.id ?? null;

      if (diretorUserId) {
        await supabaseAdmin.from("profiles").upsert({
          id: diretorUserId,
          nome: data.diretor.nome,
          email,
          cpf: data.diretor.cpf,
          must_change_password: true,
          deposito_id: depositoId,
          deposito_ativo_id: depositoId,
        } as any);
        await supabaseAdmin
          .from("user_roles")
          .upsert({ user_id: diretorUserId, role: "admin" } as any, {
            onConflict: "user_id,role",
          });
        await supabaseAdmin
          .from("usuario_depositos")
          .upsert({ user_id: diretorUserId, deposito_id: depositoId } as any);
      }
    }

    return { id: depositoId, diretorUserId };
  });

/** Edita um depósito (somente Master). */
export const editarDeposito = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      id: z.string().uuid(),
      nome: z.string().min(2),
      slug: z.string().regex(/^[a-z0-9-]+$/, "Slug: letras minúsculas, números e hífen"),
    }),
  )
  .handler(async ({ data, context }) => {
    await assertSuperAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: dup } = await supabaseAdmin
      .from("depositos")
      .select("id")
      .eq("slug", data.slug)
      .neq("id", data.id)
      .maybeSingle();
    if (dup) throw new Error("Já existe um depósito com esse slug.");

    const { error } = await supabaseAdmin
      .from("depositos")
      .update({ nome: data.nome, slug: data.slug })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Exclui um depósito (somente Master). */
export const excluirDeposito = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    await assertSuperAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    
    const { error } = await supabaseAdmin
      .from("depositos")
      .delete()
      .eq("id", data.id);
    if (error) throw new Error("Não foi possível excluir o depósito. Verifique se existem dados vinculados a ele.");
    return { ok: true };
  });

/** Ativa/desativa um depósito. */
export const alterarStatusDeposito = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string().uuid(), ativo: z.boolean() }))
  .handler(async ({ data, context }) => {
    await assertSuperAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("depositos")
      .update({ ativo: data.ativo })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
