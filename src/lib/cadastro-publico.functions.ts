import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const DEFAULT_PASSWORD = "123456";

/**
 * Auto-cadastro público de cliente (a partir da tela de login).
 * Não requer autenticação. Cria registro em `clientes`, conta de auth
 * com senha padrão 123456 e uma notificação para a equipe.
 */
export const cadastrarClientePublico = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({
      nome: z.string().min(2),
      cpf: z.string().regex(/^\d{11}$/, "CPF deve ter 11 dígitos"),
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

    // Resolve o depósito do cadastro (cada depósito tem seus próprios clientes)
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
    if (!dep) throw new Error("Selecione o depósito para concluir o cadastro.");

    // Verifica duplicidade por CPF dentro do depósito
    const { data: existente } = await supabaseAdmin
      .from("clientes")
      .select("id")
      .eq("cpf", data.cpf)
      .eq("deposito_id", dep.id)
      .maybeSingle();
    if (existente) {
      throw new Error("Você já está cadastrado neste depósito. Faça login com o seu CPF e a sua senha.");
    }

    // Insere cliente
    const { error: insErr } = await supabaseAdmin.from("clientes").insert({
      deposito_id: dep.id,
      nome: data.nome,
      cpf: data.cpf,
      telefone: data.telefone || null,
      whatsapp: data.whatsapp || null,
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
    } as any);
    if (insErr) throw new Error("Não foi possível concluir o cadastro. Tente novamente.");

    // Conta de auth: se o cliente já existe (cadastrado em outro depósito),
    // mantemos a senha atual dele e apenas o vinculamos ao novo depósito.
    const email = `${data.cpf}@gestao.local`;
    const { data: jaExiste } = await supabaseAdmin
      .from("profiles")
      .select("id")
      .eq("cpf", data.cpf)
      .maybeSingle();

    let userId: string | null = (jaExiste?.id as string | undefined) ?? null;
    let novaConta = false;

    if (!userId) {
      const { data: created, error: authErr } = await supabaseAdmin.auth.admin.createUser({
        email,
        password: DEFAULT_PASSWORD,
        email_confirm: true,
        user_metadata: {
          nome: data.nome,
          cpf: data.cpf,
          role: "cliente",
          must_change_password: true,
          deposito_id: dep.id,
        },
      });
      if (authErr && !authErr.message.toLowerCase().includes("already")) {
        throw new Error("Não foi possível criar o seu acesso. Tente novamente.");
      }
      userId = created?.user?.id ?? null;
      novaConta = !!userId;
    }

    // Vincula o usuário ao depósito escolhido (pode pertencer a vários)
    if (userId) {
      await supabaseAdmin
        .from("usuario_depositos")
        .upsert({ user_id: userId, deposito_id: dep.id } as any);
      if (novaConta) {
        await supabaseAdmin
          .from("profiles")
          .update({ deposito_id: dep.id, deposito_ativo_id: dep.id } as any)
          .eq("id", userId);
      }
    }

    // Notifica a equipe
    await supabaseAdmin.from("notificacoes").insert({
      deposito_id: dep.id,
      tipo: "novo_cliente",
      titulo: "Novo cliente cadastrado",
      mensagem: `${data.nome} acabou de se cadastrar pelo portal.`,
    } as any);

    return { ok: true, novaConta, deposito: dep.slug };
  });
