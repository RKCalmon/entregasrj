import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { exigirMaster } from "@/lib/acesso.server";

/** Lista todos os estabelecimentos (somente Master). */
export const listarDepositos = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await exigirMaster(context.supabase);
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
    await exigirMaster(context.supabase);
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
    const { error: configError } = await supabaseAdmin
      .from("empresa_config")
      .insert({ deposito_id: depositoId, nome_fantasia: data.nome });
    if (configError) throw new Error("Estabelecimento criado, mas a configuração inicial falhou: " + configError.message);

    // Vincula o Master ao novo estabelecimento (ele é admin em qualquer loja por super_admins)
    const { error: masterLinkError } = await supabaseAdmin
      .from("usuario_depositos")
      .upsert({ user_id: context.userId, deposito_id: depositoId }, { onConflict: "user_id,deposito_id", ignoreDuplicates: true });
    if (masterLinkError) throw new Error("Estabelecimento criado, mas não foi possível vinculá-lo ao Master.");

    let diretorUserId: string | null = null;
    let senhaProvisoria: string | null = null;
    if (data.diretor) {
      const cpf = data.diretor.cpf;
      // O Diretor é funcionário da loja nova com o cargo Diretor (nível admin), criado pelo gatilho da loja.
      const { data: cargo, error: cargoError } = await supabaseAdmin
        .from("cargos").select("id").eq("deposito_id", depositoId).eq("nome", "Diretor").maybeSingle();
      if (cargoError || !cargo) throw new Error("Estabelecimento criado, mas o cargo Diretor não foi encontrado.");

      // Quem já tem conta (Diretor de outra loja, por exemplo) mantém a senha atual.
      const { data: existente, error: existenteError } = await supabaseAdmin
        .from("profiles").select("id").eq("cpf", cpf).maybeSingle();
      if (existenteError) throw new Error(existenteError.message);
      diretorUserId = existente?.id ?? null;

      let novaConta: string | null = null;
      if (!diretorUserId) {
        const email = `${cpf}@gestao.local`;
        const { criarAcessoProvisorio } = await import("./senha-provisoria.server");
        // Nível e loja não vêm dos metadados (o handle_new_user os ignora): são gravados abaixo.
        const { data: created, error: authErr, senhaProvisoria: novaSenha } = await criarAcessoProvisorio(supabaseAdmin, {
          email,
          email_confirm: true,
          user_metadata: { nome: data.diretor.nome, cpf, must_change_password: true },
        });
        if (authErr) throw new Error(authErr.message);
        novaConta = created.user?.id ?? null;
        if (!novaConta) throw new Error("Não foi possível criar o acesso do Diretor.");
        diretorUserId = novaConta;
        senhaProvisoria = novaSenha;
        // CPF e loja do perfil gravados pelo servidor (o handle_new_user não copia o CPF).
        const { error: perfilError } = await supabaseAdmin.from("profiles")
          .update({ cpf, deposito_id: depositoId, deposito_ativo_id: depositoId })
          .eq("id", novaConta);
        if (perfilError) {
          await supabaseAdmin.auth.admin.deleteUser(novaConta);
          throw new Error("Não foi possível salvar o perfil do Diretor. Tente novamente.");
        }
      }
      const contaDiretor = diretorUserId;

      const { error: funcError } = await supabaseAdmin.from("funcionarios").insert({
        deposito_id: depositoId,
        nome: data.diretor.nome,
        cpf,
        cargo_id: cargo.id,
        user_id: contaDiretor,
        ativo: true,
      });
      const { error: linkError } = funcError ? { error: null } : await supabaseAdmin
        .from("usuario_depositos")
        .upsert({ user_id: contaDiretor, deposito_id: depositoId }, { onConflict: "user_id,deposito_id", ignoreDuplicates: true });
      if (funcError || linkError) {
        if (novaConta) await supabaseAdmin.auth.admin.deleteUser(novaConta);
        throw new Error("Estabelecimento criado, mas não foi possível cadastrar o Diretor: " + (funcError ?? linkError)?.message);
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
    await exigirMaster(context.supabase);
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
    await exigirMaster(context.supabase);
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
    await exigirMaster(context.supabase);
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
 *
 * O vínculo é sempre de CLIENTE: liga o cadastro de cliente à conta (portal_usuario_id,
 * que é o que dá o nível cliente) e grava usuario_depositos. Nunca cria vínculo de
 * funcionário. Cadastros já ligados a outra conta, ou com outro CPF, não são tomados.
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

    type Cadastro = { id: string; deposito_id: string; cpf: string | null; telefone: string | null; whatsapp: string | null; portal_usuario_id: string | null };
    const CAMPOS = "id, deposito_id, cpf, telefone, whatsapp, portal_usuario_id";
    let porCpf: Cadastro[] = [];

    if (cpf.length === 11) {
      const { data, error } = await supabaseAdmin
        .from("clientes")
        .select(CAMPOS)
        .or(`cpf.eq.${cpf},portal_usuario_id.eq.${context.userId}`);
      if (error) throw new Error(error.message);
      porCpf = data ?? [];
    } else {
      // Cliente sem CPF: a conta é identificada pelo celular (email tel<celular>@gestao.local)
      const { data: authUser } = await supabaseAdmin.auth.admin.getUserById(context.userId);
      const celular = String(authUser?.user?.email ?? "").match(/^tel(\d{10,11})@gestao\.local$/)?.[1] ?? "";
      if (!celular) return { depositos: [] as string[] };
      const { data, error } = await supabaseAdmin
        .from("clientes")
        .select(CAMPOS)
        .or(`portal_usuario_id.eq.${context.userId},telefone.eq.${celular},whatsapp.eq.${celular}`);
      if (error) throw new Error(error.message);
      porCpf = data ?? [];
    }

    // Um mesmo cliente pode usar celulares diferentes em estabelecimentos diferentes:
    // reunimos os números dos cadastros dele e procuramos os demais estabelecimentos.
    const celulares = new Set<string>();
    for (const r of porCpf) {
      for (const valor of [r.telefone, r.whatsapp]) {
        const digitos = String(valor ?? "").replace(/\D/g, "");
        if (digitos.length >= 10) celulares.add(digitos);
      }
    }
    const cadastros = new Map(porCpf.map((r) => [r.id, r]));
    if (celulares.size) {
      const filtro = [...celulares].flatMap((c) => [`telefone.eq.${c}`, `whatsapp.eq.${c}`]).join(",");
      const { data: porCelular, error } = await supabaseAdmin
        .from("clientes")
        .select(CAMPOS)
        .or(filtro);
      if (error) throw new Error(error.message);
      for (const r of porCelular ?? []) cadastros.set(r.id, r);
    }

    // Só cadastros desta pessoa: já ligados a ela, ou livres e sem outro CPF.
    const meus = [...cadastros.values()].filter((r) => {
      if (r.portal_usuario_id) return r.portal_usuario_id === context.userId;
      const cpfCadastro = String(r.cpf ?? "").replace(/\D/g, "");
      return !cpfCadastro || cpfCadastro === cpf;
    });

    // Garante o cadastro de cliente ligado à conta (é o que dá o nível cliente na loja).
    const livres = meus.filter((r) => !r.portal_usuario_id).map((r) => r.id);
    if (livres.length) {
      const { error } = await supabaseAdmin
        .from("clientes")
        .update({ portal_usuario_id: context.userId })
        .in("id", livres)
        .is("portal_usuario_id", null);
      if (error) throw new Error("Não foi possível vincular seus cadastros. Tente novamente.");
    }

    const lista = [...new Set(meus.map((r) => r.deposito_id))].filter(Boolean);
    if (lista.length) {
      // Só grava os vínculos que ainda faltam, em vez de regravar todos a cada acesso.
      const { data: existentes, error: existentesError } = await supabaseAdmin
        .from("usuario_depositos")
        .select("deposito_id")
        .eq("user_id", context.userId);
      if (existentesError) throw new Error("Não foi possível conferir seus estabelecimentos.");
      const ja = new Set((existentes ?? []).map((r) => String(r.deposito_id)));
      const faltam = lista.filter((d) => !ja.has(d));
      if (faltam.length) {
        const { error } = await supabaseAdmin
          .from("usuario_depositos")
          .upsert(faltam.map((deposito_id) => ({ user_id: context.userId, deposito_id })), { onConflict: "user_id,deposito_id", ignoreDuplicates: true });
        if (error) throw new Error("Não foi possível vincular seus estabelecimentos. Tente novamente.");
      }
    }
    return { depositos: lista };
  });
