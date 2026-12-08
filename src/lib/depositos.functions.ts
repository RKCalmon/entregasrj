import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { exigirMaster } from "@/lib/depositos.server";

/** Lista todos os estabelecimentos (somente Master). */
export const listarDepositos = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await exigirMaster(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("depositos")
      .select("id, nome, slug, ativo, created_at, empresa_config(nome_fantasia)")
      .order("created_at");
    if (error) throw new Error(error.message);
    const lista = (data ?? []) as Array<{
      id: string; 
      nome: string; 
      slug: string; 
      ativo: boolean; 
      created_at: string;
      empresa_config?: { nome_fantasia: string | null } | null;
    }>;
    return lista.map((deposito) => ({
      ...deposito,
      nome: deposito.empresa_config?.nome_fantasia?.trim() || deposito.nome,
    }));
  });

/** Cria um estabelecimento e, opcionalmente, o Diretor inicial (senha provisória individual). */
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
    await exigirMaster(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: dup } = await supabaseAdmin
      .from("depositos")
      .select("id")
      .eq("slug", data.slug)
      .maybeSingle();
    if (dup) throw new Error("Já existe um estabelecimento com esse slug.");

    const { data: novo, error } = await supabaseAdmin
      .from("depositos")
      .insert({ nome: data.nome, slug: data.slug, ativo: true })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    if (!novo?.id) throw new Error("Não foi possível identificar o estabelecimento criado.");
    const depositoId = novo.id as string;

    // Config inicial da empresa para o novo estabelecimento
    await supabaseAdmin
      .from("empresa_config")
      .insert({ deposito_id: depositoId, nome_fantasia: data.nome } as any);

    // Vincula o Master ao novo estabelecimento
    await supabaseAdmin
      .from("usuario_depositos")
      .upsert({ user_id: context.userId, deposito_id: depositoId } as any);

    let diretorUserId: string | null = null;
    let senhaProvisoria: string | null = null;
    if (data.diretor) {
      const email = `${data.diretor.cpf}@gestao.local`;
      const { criarAcessoProvisorio } = await import("./senha-provisoria.server");
      const { data: created, error: authErr, senhaProvisoria: novaSenha } = await criarAcessoProvisorio(supabaseAdmin, {
        email,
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
      senhaProvisoria = novaSenha;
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

    return { id: depositoId, diretorUserId, senhaProvisoria };
  });

/** Edita um estabelecimento (somente Master). */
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
    await exigirMaster(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: dup } = await supabaseAdmin
      .from("depositos")
      .select("id")
      .eq("slug", data.slug)
      .neq("id", data.id)
      .maybeSingle();
    if (dup) throw new Error("Já existe um estabelecimento com esse slug.");

    const { error } = await supabaseAdmin
      .from("depositos")
      .update({ nome: data.nome, slug: data.slug })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    const { error: configError } = await supabaseAdmin
      .from("empresa_config")
      .upsert({ deposito_id: data.id, nome_fantasia: data.nome } as any, { onConflict: "deposito_id" });
    if (configError) throw new Error(configError.message);
    return { ok: true };
  });

/** Exclui um estabelecimento (somente Master). */
export const excluirDeposito = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    await exigirMaster(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { count } = await supabaseAdmin.from("depositos").select("id", { count: "exact", head: true });
    if ((count ?? 0) <= 1) throw new Error("Não é possível excluir o único estabelecimento do sistema.");
    const { error } = await supabaseAdmin
      .from("depositos")
      .delete()
      .eq("id", data.id);
    if (error) throw new Error("Não foi possível excluir o estabelecimento.");
    return { ok: true };
  });

/** Ativa/desativa um estabelecimento. */
export const alterarStatusDeposito = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string().uuid(), ativo: z.boolean() }))
  .handler(async ({ data, context }) => {
    await exigirMaster(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("depositos")
      .update({ ativo: data.ativo })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/**
 * Vincula o usuário a todos os estabelecimentos onde ele aparece como cliente — pelo
 * mesmo CPF ou pelo mesmo celular/WhatsApp de um cadastro dele — e devolve os
 * ids. Assim quem é cliente em mais de um estabelecimento vê a lista completa ao entrar,
 * sem precisar se cadastrar de novo em cada unidade.
 */
export const sincronizarDepositosCliente = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: perfil } = await context.supabase
      .from("profiles")
      .select("cpf")
      .eq("id", context.userId)
      .maybeSingle();
    const cpf = String(perfil?.cpf ?? "").replace(/\D/g, "");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    let porCpf: Array<Record<string, unknown>> = [];

    if (cpf.length === 11) {
      const { data, error } = await supabaseAdmin
        .from("clientes")
        .select("deposito_id, telefone, whatsapp")
        .eq("cpf", cpf);
      if (error) throw new Error(error.message);
      porCpf = data ?? [];
    } else {
      // Cliente sem CPF: a conta é identificada pelo celular (email tel<celular>@gestao.local)
      const { data: authUser } = await supabaseAdmin.auth.admin.getUserById(context.userId);
      const celular = String(authUser?.user?.email ?? "").match(/^tel(\d{10,11})@gestao\.local$/)?.[1] ?? "";
      if (!celular) return { depositos: [] as string[] };
      const { data, error } = await supabaseAdmin
        .from("clientes")
        .select("deposito_id, telefone, whatsapp")
        .or(`portal_usuario_id.eq.${context.userId},telefone.eq.${celular},whatsapp.eq.${celular}`);
      if (error) throw new Error(error.message);
      porCpf = data ?? [];
    }

    const ids = new Set<string>((porCpf ?? []).map((r: any) => String(r.deposito_id)));

    // Um mesmo cliente pode usar celulares diferentes em estabelecimentos diferentes:
    // reunimos os números dos cadastros dele e procuramos os demais estabelecimentos.
    const celulares = new Set<string>();
    for (const r of porCpf ?? []) {
      for (const valor of [r.telefone, r.whatsapp]) {
        const digitos = String(valor ?? "").replace(/\D/g, "");
        if (digitos.length >= 10) celulares.add(digitos);
      }
    }

    if (celulares.size) {
      const filtro = [...celulares].flatMap((c) => [`telefone.eq.${c}`, `whatsapp.eq.${c}`]).join(",");
      const { data: porCelular } = await supabaseAdmin
        .from("clientes")
        .select("deposito_id")
        .or(filtro);
      for (const r of porCelular ?? []) ids.add(String(r.deposito_id));
    }

    const lista = [...ids].filter(Boolean);
    if (lista.length) {
      // Só grava os vínculos que ainda faltam, em vez de regravar todos a cada acesso.
      const { data: existentes } = await supabaseAdmin
        .from("usuario_depositos")
        .select("deposito_id")
        .eq("user_id", context.userId);
      const ja = new Set((existentes ?? []).map((r: any) => String(r.deposito_id)));
      const faltam = lista.filter((d) => !ja.has(d));
      if (faltam.length) {
        await supabaseAdmin
          .from("usuario_depositos")
          .upsert(faltam.map((deposito_id) => ({ user_id: context.userId, deposito_id })) as any);
      }
    }
    return { depositos: lista };
  });
