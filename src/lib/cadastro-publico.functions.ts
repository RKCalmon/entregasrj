import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { emailDeIdentificador } from "./auth-login.shared";

import { senhaCadastroSchema, erroCriacaoAcesso } from "./cadastro-senha";

export const verificarTelefoneCadastro = createServerFn({ method: "POST" })
  .inputValidator(z.object({ slug: z.string().min(1).max(80), telefone: z.string().regex(/^\d{10,11}$/) }))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: dep, error: depError } = await supabaseAdmin.from("depositos").select("id").eq("slug", data.slug).eq("ativo", true).maybeSingle();
    if (depError || !dep) throw new Error("Não foi possível verificar o estabelecimento.");
    const { data: existe, error } = await supabaseAdmin.rpc("cliente_telefone_cadastrado", { _deposito: dep.id, _telefone: data.telefone });
    if (error) throw new Error("Não foi possível verificar o telefone. Tente novamente.");
    return { cadastrado: existe === true };
  });

/**
 * Auto-cadastro público de cliente (a partir da tela de login).
 * Não requer autenticação. Cria registro em `clientes`, conta de auth
 * com a senha escolhida pelo cliente e uma notificação para a equipe.
 * CPF é opcional para clientes — quem não informa CPF entra com o celular.
 */
export const cadastrarClientePublico = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({
      nome: z.string().min(2),
      senha: senhaCadastroSchema,
      cpf: z.string().regex(/^\d{11}$/, "CPF deve ter 11 dígitos").optional().or(z.literal("")),
      telefone: z.string().optional(),
      whatsapp: z.string().optional(),
      email: z.string().email().optional().or(z.literal("")),
      cep: z.string().optional(),
      logradouro: z.string().optional(),
      numero: z.string().optional(),
      complemento: z.string().optional(),
      bairro: z.string().optional(),
      cidade: z.string().optional(),
      uf: z.string().optional(),
      ponto_referencia: z.string().optional(),
      deposito_slug: z.string().optional(),
    }),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const cpf = (data.cpf ?? "").replace(/\D/g, "");
    const telefone = (data.telefone ?? "").replace(/\D/g, "");
    const whatsapp = (data.whatsapp ?? "").replace(/\D/g, "");
    const celular = telefone.length >= 10 ? telefone : whatsapp.length >= 10 ? whatsapp : "";

    // Sem CPF, o celular vira o identificador de acesso — então é obrigatório.
    if (!cpf && !celular) {
      throw new Error("Informe um celular (DDD + número) para o seu acesso.");
    }

    // Resolve o estabelecimento do cadastro (cada estabelecimento tem seus próprios clientes)
    const { data: ativos } = await supabaseAdmin
      .from("depositos")
      .select("id, slug")
      .eq("ativo", true);
    const lista = (ativos ?? []) as Array<{ id: string; slug: string }>;
    const dep = data.deposito_slug
      ? lista.find((d) => d.slug === data.deposito_slug)
      : lista.length === 1
        ? lista[0]
        : null;
    if (!dep) throw new Error("Selecione o estabelecimento para concluir o cadastro.");
    {
      const { data: cfgBloq } = await supabaseAdmin
        .from("empresa_config").select("data_limite_acesso").eq("deposito_id", dep.id).maybeSingle();
      const lim = (cfgBloq as any)?.data_limite_acesso as string | null;
      const hojeIso = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
      if (lim && lim < hojeIso) throw new Error("Este estabelecimento não está disponível para cadastro no momento.");
    }

    if (telefone.length >= 10) {
      const { data: existe, error } = await supabaseAdmin.rpc("cliente_telefone_cadastrado", { _deposito: dep.id, _telefone: telefone });
      if (error) throw new Error("Não foi possível verificar o telefone. Tente novamente.");
      if (existe) throw new Error("Este telefone já está cadastrado neste estabelecimento. Utilize o cadastro existente.");
    }
    // Verifica duplicidade por CPF dentro do estabelecimento (somente quando há CPF)
    if (cpf) {
      const { data: existente } = await supabaseAdmin
        .from("clientes")
        .select("id")
        .eq("cpf", cpf)
        .eq("deposito_id", dep.id)
        .maybeSingle();
      if (existente) {
        throw new Error("Você já está cadastrado neste estabelecimento. Faça login com o seu CPF e a sua senha.");
      }
    }

    // Conta de auth: se o cliente já existe (cadastrado em outro estabelecimento),
    // mantemos a senha atual dele e apenas o vinculamos ao novo estabelecimento.
    const identificador = cpf || celular;
    const tipo = cpf ? "cpf" as const : "telefone" as const;
    const email = emailDeIdentificador(identificador, tipo);
    let userId: string | null = null;

    if (cpf) {
      const { data: jaExiste } = await supabaseAdmin
        .from("profiles")
        .select("id")
        .eq("cpf", cpf)
        .maybeSingle();
      userId = (jaExiste?.id as string | undefined) ?? null;
    }

    let novaConta = false;

    if (!userId) {
      const { data: created, error: authErr } = await supabaseAdmin.auth.admin.createUser({
        email,
        password: data.senha,
        email_confirm: true,
        // Nível e loja não vêm dos metadados (o handle_new_user os ignora): são gravados abaixo.
        user_metadata: {
          nome: data.nome,
          cpf: cpf || null,
          telefone: celular || null,
          must_change_password: false,
        },
      });
      if (authErr && !authErr.message.toLowerCase().includes("already")) {
        throw new Error(erroCriacaoAcesso(authErr));
      }
      userId = created?.user?.id ?? null;
      novaConta = !!userId;

      if (!userId) {
        // Conta já existe no auth: localiza pelo e-mail sintético
        const { data: list } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 1000 });
        userId = list?.users.find((u) => u.email?.toLowerCase() === email)?.id ?? null;
      }

      // O handle_new_user não copia o CPF dos metadados: o servidor grava no perfil quando ele
      // está vazio (conta nova ou já existente no Auth) e recusa um CPF diferente.
      if (userId && cpf) {
        const { garantirCpfDoPerfil } = await import("./cadastro-identidade.server");
        try { await garantirCpfDoPerfil(supabaseAdmin, userId, cpf); }
        catch (e) {
          if (novaConta) {
            await supabaseAdmin.auth.admin.deleteUser(userId);
            throw new Error("Não foi possível concluir o cadastro. Tente novamente.");
          }
          throw e;
        }
      }
    }

    if (!userId) throw new Error("Não foi possível localizar o seu acesso. Tente novamente.");

    // Insere cliente
    const { data: clienteCriado, error: insErr } = await supabaseAdmin.from("clientes").insert({
      deposito_id: dep.id,
      nome: data.nome,
      cpf: cpf || null,
      telefone: telefone || null,
      whatsapp: whatsapp || null,
      email: data.email || null,
      cep: data.cep || null,
      logradouro: data.logradouro || null,
      numero: data.numero || null,
      complemento: data.complemento || null,
      bairro: data.bairro || null,
      cidade: data.cidade || null,
      uf: data.uf || null,
      ponto_referencia: data.ponto_referencia || null,
      ativo: true,
    } as any).select('id').single();
    if (insErr || !clienteCriado) {
      if (novaConta) {
        const { error: cleanupError } = await supabaseAdmin.auth.admin.deleteUser(userId);
        if (cleanupError) throw new Error("Seu acesso foi criado, mas o cadastro ficou incompleto. Fale com o estabelecimento.");
      }
      throw new Error(insErr?.code === "23505" ? "Este telefone ou CPF já está cadastrado neste estabelecimento. Utilize o cadastro existente." : "Não foi possível concluir o cadastro. Tente novamente.");
    }


    // Vincula o usuário ao estabelecimento escolhido (pode pertencer a vários): o cadastro de
    // cliente ligado à conta dá o nível cliente; usuario_depositos deixa trocar para a loja.
    if (userId) {
      const { error: linkError } = await supabaseAdmin.from('clientes').update({ portal_usuario_id: userId }).eq('id', clienteCriado.id).eq('deposito_id', dep.id);
      if (linkError) throw new Error('Seu cadastro foi salvo, mas não foi possível vincular o acesso. Tente entrar novamente.');
      const { error: lojaError } = await supabaseAdmin
        .from("usuario_depositos")
        .upsert({ user_id: userId, deposito_id: dep.id }, { onConflict: "user_id,deposito_id", ignoreDuplicates: true });
      if (lojaError) throw new Error('Seu cadastro foi salvo, mas não foi possível vincular o acesso. Tente entrar novamente.');
      if (novaConta) {
        const { error: perfilError } = await supabaseAdmin
          .from("profiles")
          .update({ deposito_id: dep.id, deposito_ativo_id: dep.id })
          .eq("id", userId);
        if (perfilError) throw new Error('Seu cadastro foi salvo, mas não foi possível concluir o acesso. Tente entrar novamente.');
      }
    }

    // Notifica a equipe
    await supabaseAdmin.from("notificacoes").insert({
      deposito_id: dep.id,
      tipo: "novo_cliente",
      titulo: "Novo cliente cadastrado",
      mensagem: `${data.nome} acabou de se cadastrar pelo portal.`,
    } as any);

    return { ok: true, novaConta, deposito: dep.slug, identificador, tipo, cliente_id: clienteCriado.id as string };
  });
