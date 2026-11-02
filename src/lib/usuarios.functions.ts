import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { emailDeIdentificador } from "./auth-login.shared";

const DEFAULT_PASSWORD = "123456";

export const editarCadastroSistema = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string().uuid(), tabela: z.enum(['clientes', 'funcionarios']), dados: z.object({
    nome: z.string().trim().min(1), cpf: z.string().regex(/^\d{11}$/).nullable(),
    telefone: z.string().regex(/^\d{10,11}$/).nullable(), whatsapp: z.string().regex(/^\d{10,11}$/).nullable(),
    email: z.string().nullable().optional(), cargo_id: z.string().uuid().nullable().optional(), ativo: z.boolean(),
    cep: z.string().nullable(), logradouro: z.string().nullable(), numero: z.string().nullable(),
    complemento: z.string().nullable(), bairro: z.string().nullable(), cidade: z.string().nullable(), uf: z.string().nullable(),
    limite_fiado: z.number().nonnegative().optional(), pode_comprar_fiado: z.boolean().optional(),
    observacoes: z.string().nullable().optional(), ponto_referencia: z.string().nullable().optional(), pode_pedir_app: z.boolean().optional(),
  }).strict() }))
  .handler(async ({ data, context }) => {
    await assertCanRegister(context.supabase, context.userId, 'staff');
    if (data.tabela === 'funcionarios') await assertAdminOrManager(context.supabase, context.userId);
    const { data: anterior, error } = await context.supabase.from(data.tabela).select('*').eq('id', data.id).single();
    if (error || !anterior) throw new Error('Cadastro não encontrado neste estabelecimento.');
    if (data.tabela === 'funcionarios' && !data.dados.cpf) throw new Error('CPF é obrigatório para membros da equipe.');
    const dados = { ...data.dados };
    if (data.tabela === 'clientes') { delete dados.cargo_id; delete dados.email; }
    else { delete dados.limite_fiado; delete dados.pode_comprar_fiado; delete dados.observacoes; delete dados.ponto_referencia; delete dados.pode_pedir_app; }
    if (dados.cargo_id) {
      const { data: cargo } = await context.supabase.from('cargos').select('id').eq('id', dados.cargo_id).eq('deposito_id', anterior.deposito_id).maybeSingle();
      if (!cargo) throw new Error('Cargo não encontrado neste estabelecimento.');
    }
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { editarCadastroEConta } = await import('./cadastro-identidade.server');
    await editarCadastroEConta(supabaseAdmin, data.tabela, anterior, dados);
    return { ok: true };
  });

async function assertAdminOrManager(supabase: any, userId: string) {
  const { data, error } = await supabase.rpc("is_admin_or_manager", { _user_id: userId });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Acesso negado: apenas Diretor ou Gerente.");
}

/** Registra na auditoria ações feitas com acesso privilegiado (sem sessão do usuário no banco). */
async function auditar(
  supabaseAdmin: any,
  depositoId: string | null,
  userId: string,
  acao: string,
  entidade: string,
  descricao: string,
  registroId?: string | null,
  detalhes?: Record<string, unknown>,
) {
  try {
    await supabaseAdmin.rpc("registrar_auditoria", {
      _deposito_id: depositoId,
      _user_id: userId,
      _acao: acao,
      _entidade: entidade,
      _descricao: descricao,
      _registro_id: registroId ?? null,
      _valor: null,
      _detalhes: detalhes ?? null,
    });
  } catch {
    // Auditoria nunca deve impedir a operação principal.
  }
}

/**
 * Permite Diretor/Gerente (qualquer role) ou Caixa (apenas role 'staff' ou 'cliente').
 * Caixa = funcionário cujo cargo se chama "Caixa".
 */
async function assertCanRegister(supabase: any, userId: string, targetRole: string) {
  const { data: isAdmin } = await supabase.rpc("is_admin_or_manager", { _user_id: userId });
  if (isAdmin) return;
  // Verificar se é Caixa
  const { data: prof } = await supabase
    .from("profiles")
    .select("cargos(nome)")
    .eq("id", userId)
    .maybeSingle();
  const cargoNome = ((prof as any)?.cargos?.nome ?? "").toLowerCase();
  if (cargoNome !== "caixa") {
    throw new Error("Acesso negado: apenas Diretor, Gerente ou Caixa podem cadastrar.");
  }
  if (targetRole === "admin" || targetRole === "manager") {
    throw new Error("Caixa não pode cadastrar Diretor ou Gerente.");
  }
}

/**
 * Cria uma conta de auth (email sintético baseado no CPF) com senha padrão 123456.
 * Disponível apenas para admin/manager.
 */
export const criarUsuarioAuth = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      cpf: z.string().regex(/^\d{11}$/, "CPF deve ter 11 dígitos").optional().or(z.literal("")),
      telefone: z.string().optional(),
      nome: z.string().min(1),
      role: z.enum(["admin", "manager", "staff", "cliente"]),
    }),
  )
  .handler(async ({ data, context }) => {
    await assertCanRegister(context.supabase, context.userId, data.role);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const cpf = (data.cpf ?? "").replace(/\D/g, "");
    const celular = (data.telefone ?? "").replace(/\D/g, "");

    // Equipe sempre precisa de CPF; cliente sem CPF usa o celular como acesso.
    if (data.role !== "cliente" && !cpf) {
      throw new Error("CPF é obrigatório para membros da equipe.");
    }
    if (!cpf && celular.length < 10) {
      throw new Error("Informe o celular do cliente (DDD + número) para criar o acesso.");
    }

    // O novo usuário nasce no mesmo estabelecimento de quem o cadastrou
    const { data: depAtual } = await context.supabase.rpc("deposito_ativo", {
      _user_id: context.userId,
    });
    if (!depAtual) throw new Error("Selecione um estabelecimento antes de cadastrar.");

    const identificador = cpf || celular;
    const email = emailDeIdentificador(identificador, cpf ? "cpf" : "telefone");

    // Se a pessoa já tem conta (cadastrada em outro estabelecimento), reaproveita o acesso
    let userId: string | null = null;
    if (cpf) {
      const { data: existente } = await supabaseAdmin
        .from("profiles")
        .select("id")
        .eq("cpf", cpf)
        .maybeSingle();
      userId = (existente?.id as string | undefined) ?? null;
    }

    if (!userId) {
      const { data: created, error } = await supabaseAdmin.auth.admin.createUser({
        email,
        password: DEFAULT_PASSWORD,
        email_confirm: true,
        user_metadata: {
          nome: data.nome,
          cpf: cpf || null,
          telefone: celular || null,
          role: data.role,
          must_change_password: true,
          deposito_id: depAtual,
        },
      });
      if (error && !error.message.toLowerCase().includes("already")) {
        throw new Error(error.message);
      }
      userId = created?.user?.id ?? null;

      if (!userId) {
        // Conta existe no auth mas sem profile: localiza pelo e-mail
        const { data: list } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 1000 });
        userId = list?.users.find((u) => u.email?.toLowerCase() === email)?.id ?? null;
      }
    }

    if (!userId) throw new Error("Não foi possível criar o acesso deste usuário.");

    let registros = data.role === 'cliente'
      ? supabaseAdmin.from('clientes').update({ portal_usuario_id: userId }).eq('deposito_id', depAtual)
      : supabaseAdmin.from('funcionarios').update({ user_id: userId }).eq('deposito_id', depAtual);
    registros = cpf ? registros.eq('cpf', cpf) : registros.eq('telefone', celular);
    const { error: vinculoError } = await registros;
    if (vinculoError) throw new Error(vinculoError.message);

    // Vincula ao estabelecimento atual (a pessoa pode pertencer a vários)
    await supabaseAdmin
      .from("usuario_depositos")
      .upsert({ user_id: userId, deposito_id: depAtual } as any);

    // Garante o papel no sistema
    await supabaseAdmin
      .from("user_roles")
      .upsert({ user_id: userId, role: data.role } as any, {
        onConflict: "user_id,role",
        ignoreDuplicates: true,
      });

    await auditar(supabaseAdmin, depAtual, context.userId, "criacao_usuario", "profiles",
      `Usuário ${data.nome} (${cpf ? `CPF ${cpf}` : `celular ${celular}`}) cadastrado com perfil ${data.role}.`, userId, { cpf: cpf || null, telefone: celular || null, role: data.role });

    return { userId };
  });


/**
 * Reseta a senha do usuário para a padrão 123456 e força troca no próximo login.
 * O cliente tem sempre a mesma senha no sistema todo: o reset alcança todas as
 * contas ligadas à mesma pessoa (pelo CPF e pelos celulares dos cadastros dela
 * em qualquer estabelecimento).
 */
export const resetarSenhaUsuario = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({
    cpf: z.string().regex(/^\d{11}$/).optional().or(z.literal("")),
    telefone: z.string().optional(),
  }))
  .handler(async ({ data, context }) => {
    await assertAdminOrManager(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const cpf = (data.cpf ?? "").replace(/\D/g, "");
    const celular = (data.telefone ?? "").replace(/\D/g, "");
    if (!cpf && celular.length < 10) throw new Error("Informe o CPF ou o celular do usuário.");

    // Reúne todos os identificadores da pessoa: o CPF/celular informado mais
    // os CPFs e celulares de todos os cadastros dela em qualquer estabelecimento.
    const cpfs = new Set<string>();
    const celulares = new Set<string>();
    if (cpf) cpfs.add(cpf);
    if (celular.length >= 10) celulares.add(celular);

    const filtros: string[] = [];
    if (cpf) filtros.push(`cpf.eq.${cpf}`);
    if (celular.length >= 10) filtros.push(`telefone.eq.${celular}`, `whatsapp.eq.${celular}`);
    const { data: cadastros } = await supabaseAdmin
      .from("clientes")
      .select("cpf, telefone, whatsapp, portal_usuario_id")
      .or(filtros.join(","));
    for (const row of cadastros ?? []) {
      const c = String(row.cpf ?? "").replace(/\D/g, "");
      if (c.length === 11) cpfs.add(c);
      for (const v of [row.telefone, row.whatsapp]) {
        const d = String(v ?? "").replace(/\D/g, "");
        if (d.length >= 10) celulares.add(d);
      }
    }

    const emails = new Set<string>([
      ...[...cpfs].map((c) => emailDeIdentificador(c, "cpf")),
      ...[...celulares].map((t) => emailDeIdentificador(t, "telefone")),
    ]);
    const contasVinculadas = new Set((cadastros ?? []).map(row => row.portal_usuario_id).filter(Boolean));

    const { data: list, error: listErr } = await supabaseAdmin.auth.admin.listUsers({
      page: 1,
      perPage: 1000,
    });
    if (listErr) throw new Error(listErr.message);
    const usuarios = list.users.filter((u) => contasVinculadas.has(u.id) || (u.email && emails.has(u.email.toLowerCase())));
    if (!usuarios.length) throw new Error("Usuário não possui conta de acesso.");

    for (const user of usuarios) {
      const { error: updErr } = await supabaseAdmin.auth.admin.updateUserById(user.id, {
        password: DEFAULT_PASSWORD,
      });
      if (updErr) throw new Error(updErr.message);

      const { error: profErr } = await supabaseAdmin
        .from("profiles")
        .update({ must_change_password: true })
        .eq("id", user.id);
      if (profErr) throw new Error(profErr.message);
    }

    const { data: depAtual } = await context.supabase.rpc("deposito_atual_usuario");
    await auditar(supabaseAdmin, (depAtual as unknown as string | null) ?? null, context.userId,
      "reset_senha", "acesso", `Senha do usuário ${cpf ? `de CPF ${cpf}` : `de celular ${celular}`} resetada para a senha inicial em todos os estabelecimentos.`, usuarios[0].id);

    return { ok: true, contas: usuarios.length };
  });

/**
 * Atualiza a senha do próprio usuário e marca must_change_password=false.
 * Regras de força aplicadas no servidor de acordo com o role.
 */
export const trocarSenhaPropria = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ novaSenha: z.string().min(6) }))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    // Buscar role
    const { data: roles } = await supabase.from("user_roles").select("role").eq("user_id", userId);
    const isStaff = (roles ?? []).some((r: any) => ["admin", "manager", "staff"].includes(r.role));
    const p = data.novaSenha;
    if (isStaff) {
      if (p.length < 8) throw new Error("A senha deve ter no mínimo 8 caracteres.");
      if (!/[A-Z]/.test(p)) throw new Error("A senha deve conter ao menos uma letra maiúscula.");
      if (!/[a-z]/.test(p) && !/\d/.test(p))
        throw new Error("A senha deve ser alfanumérica (letras e números).");
      if (!/[^A-Za-z0-9]/.test(p))
        throw new Error("A senha deve conter ao menos um caractere especial.");
    } else {
      if (p.length < 6) throw new Error("A senha deve ter no mínimo 6 caracteres.");
    }

    // A senha em si é trocada pelo próprio usuário no navegador
    // (supabase.auth.updateUser), que preserva a sessão ativa. Atualizar a
    // senha pela API admin revoga a sessão e derrubaria o usuário no login.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error: profErr } = await supabaseAdmin
      .from("profiles")
      .update({ must_change_password: false })
      .eq("id", userId);
    if (profErr) throw new Error(profErr.message);

    const { data: depAtual } = await supabase.rpc("deposito_atual_usuario");
    await auditar(supabaseAdmin, (depAtual as unknown as string | null) ?? null, userId,
      "troca_senha", "acesso", "Usuário alterou a própria senha.", userId);

    return { ok: true };
  });

/**
 * Exclui completamente um cadastro: registro em funcionarios/clientes,
 * profile, user_roles e a conta de auth associada ao CPF.
 */
export const excluirUsuarioCompleto = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      cpf: z.string().regex(/^\d{11}$/).optional(),
      telefone: z.string().optional(),
      funcionarioId: z.string().uuid().optional(),
      clienteId: z.string().uuid().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    await assertAdminOrManager(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Só age no estabelecimento ativo de quem está excluindo — os outros estabelecimentos não são afetados.
    const { data: depAtual } = await context.supabase.rpc("deposito_atual_usuario");
    const depId = depAtual as unknown as string | null;
    if (!depId) throw new Error("Estabelecimento não identificado.");

    const tabela = data.funcionarioId ? 'funcionarios' : 'clientes';
    const id = data.funcionarioId || data.clienteId;
    if (!id) throw new Error('Informe o cadastro a excluir.');
    const { data: registro, error: registroError } = await context.supabase.from(tabela).select('*').eq('id', id).eq('deposito_id', depId).single();
    if (registroError || !registro) throw new Error('Cadastro não encontrado neste estabelecimento.');
    const { contaDoCadastro } = await import('./cadastro-identidade.server');
    const userId = await contaDoCadastro(supabaseAdmin, registro, tabela === 'funcionarios');
    if (userId === context.userId) throw new Error('Não é possível excluir seu próprio acesso.');
    async function conferir(resultado: any) { if (resultado.error) throw new Error(resultado.error.message); }
    if (userId) {
      const { count, error } = await supabaseAdmin.from('caixa_sessoes').select('id', { count: 'exact', head: true }).eq('aberto_por', userId);
      if (error) throw new Error(error.message);
      if (count) throw new Error('Este membro tem aberturas de caixa registradas. A exclusão foi bloqueada para não apagar o histórico financeiro.');
    }
    if (data.clienteId) {
      await conferir(await supabaseAdmin.from('vendas').update({ cliente_id: null }).eq('cliente_id', id).eq('deposito_id', depId));
      await conferir(await supabaseAdmin.from('cliente_lancamentos').delete().eq('cliente_id', id).eq('deposito_id', depId));
    }
    await conferir(await supabaseAdmin.from(tabela).delete().eq('id', id).eq('deposito_id', depId));
    if (userId) {
      const { data: clientesRestantes, error: ce } = await supabaseAdmin.from('clientes').select('deposito_id').eq('portal_usuario_id', userId);
      const { data: equipeRestante, error: fe } = await supabaseAdmin.from('funcionarios').select('deposito_id').eq('user_id', userId);
      if (ce || fe) throw new Error('Não foi possível conferir os demais vínculos da conta.');
      const restanteNoDep = [...(clientesRestantes ?? []), ...(equipeRestante ?? [])].some(r => r.deposito_id === depId);
      if (!restanteNoDep) await conferir(await supabaseAdmin.from('usuario_depositos').delete().eq('user_id', userId).eq('deposito_id', depId));
      const { data: vinculos, error: ve } = await supabaseAdmin.from('usuario_depositos').select('deposito_id').eq('user_id', userId);
      if (ve) throw new Error(ve.message);
      if (!vinculos?.length && !clientesRestantes?.length && !equipeRestante?.length) {
        // Preserve financial records, but detach the removed operator's identity.
        for (const [table, column] of [['caixa_movimentos','created_by'], ['estoque_movimentos','created_by'], ['vendas','vendedor_id'], ['caixa_sessoes','fechado_por']]) {
          await conferir(await supabaseAdmin.from(table as any).update({ [column]: null }).eq(column, userId));
        }
        const { count, error: caixaError } = await supabaseAdmin.from('caixa_sessoes').select('id', { count: 'exact', head: true }).eq('aberto_por', userId);
        if (caixaError) throw new Error(caixaError.message);
        if (count) throw new Error('Cadastro removido, mas a conta possui aberturas de caixa vinculadas. O acesso precisa ser regularizado antes da exclusão definitiva.');
        await conferir(await supabaseAdmin.from('push_subscriptions').delete().eq('user_id', userId));
        await conferir(await supabaseAdmin.auth.admin.deleteUser(userId));
      } else {
        const restante = vinculos?.[0] ?? clientesRestantes?.[0] ?? equipeRestante?.[0];
        if (restante) await conferir(await supabaseAdmin.from('profiles').update({ deposito_id: restante.deposito_id, deposito_ativo_id: null }).eq('id', userId).eq('deposito_id', depId));
        await conferir(await supabaseAdmin.from('profiles').update({ deposito_ativo_id: null }).eq('id', userId).eq('deposito_ativo_id', depId));
      }
    }

    const alvo = data.funcionarioId ? "funcionário" : data.clienteId ? "cliente" : "usuário";
    await auditar(supabaseAdmin, depId, context.userId, "exclusao_usuario", "profiles",
      `Cadastro de ${alvo}${data.cpf ? ` (CPF ${data.cpf})` : ""} excluído deste estabelecimento.`,
      data.funcionarioId ?? data.clienteId ?? null, { cpf: data.cpf ?? null });

    return { ok: true };
  });
