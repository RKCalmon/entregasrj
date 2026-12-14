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
          // I1: a conta nasce com a chave dos celulares (vazia: o Diretor é cadastrado só com
          // nome e CPF). Celulares entram depois por "Adicionar celular ao acesso".
          app_metadata: { telefones: [] },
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
 * O vínculo é sempre de CLIENTE e nunca de funcionário (cadastrosDoCliente):
 * - liga à conta (portal_usuario_id, que dá o nível cliente) só o cadastro que bate direto
 *   com a identidade da conta: o CPF do perfil ou o celular do login (conta por celular).
 *   Pelo CPF, só se o celular do cadastro também é da conta ou se ele não tem celular (D1);
 *   com outro celular, ele não é ligado nem listado;
 * - o achado só pelo celular de outro cadastro (segundo salto) entra apenas na lista de
 *   lojas (usuario_depositos), sem nível;
 * - cadastros de outra conta, ou com outro CPF, não são tomados.
 */
export const sincronizarDepositosCliente = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    // Identidade da conta como no banco (atualizar_meu_cadastro): CPF do perfil ou, sem ele, o
    // do e-mail de login; celular do e-mail tel<dígitos>@ (identidadeDaConta).
    const { data: perfil } = await context.supabase
      .from("profiles")
      .select("cpf, email")
      .eq("id", context.userId)
      .maybeSingle();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    let email = (perfil as { email?: string | null } | null)?.email ?? null;
    if (!email) {
      const { data: authUser } = await supabaseAdmin.auth.admin.getUserById(context.userId);
      email = authUser?.user?.email ?? null;
    }
    const { sincronizarLojasDaConta } = await import("./depositos.server");
    return sincronizarLojasDaConta(supabaseAdmin, context.userId, { email, cpf: (perfil as { cpf?: string | null } | null)?.cpf ?? null });
  });
