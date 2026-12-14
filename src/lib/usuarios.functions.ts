import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { emailDeIdentificador } from "./auth-login.shared";
import { MSG_SEM_PERMISSAO } from "./acesso.shared";
import { auditar } from "./auditoria.server";
import { cadastrosPorIdentificador, contasComIdentidadeNaLoja, exigirCargoPermitido, exigirContaParaCargoAdmin, exigirCpfSemCargoAdmin, exigirNivel, exigirPodeAdicionarCelular, exigirPodeAlterarConta, exigirPodeAtribuirCargo, exigirPodeExcluirCadastro, nivelDoCargo } from "./acesso.server";

/** Edita cadastro de cliente ou funcionário da loja ativa (e a conta ligada). Só admin ou gerente. */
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
    const acesso = await exigirNivel(context.supabase, 'gerente', context.userId);
    const { data: anterior, error } = await context.supabase.from(data.tabela).select('*').eq('id', data.id).eq('deposito_id', acesso.depositoId).single();
    if (error || !anterior) throw new Error('Cadastro não encontrado neste estabelecimento.');
    if (data.tabela === 'funcionarios' && !data.dados.cpf) throw new Error('CPF é obrigatório para membros da equipe.');
    const dados = { ...data.dados };
    if (data.tabela === 'clientes') { delete dados.cargo_id; delete dados.email; }
    else { delete dados.limite_fiado; delete dados.pode_comprar_fiado; delete dados.observacoes; delete dados.ponto_referencia; delete dados.pode_pedir_app; }
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    if (data.tabela === 'funcionarios') {
      // O servidor grava com a chave de serviço, que o gatilho do banco deixa passar: a regra
      // do cargo admin (dar, trocar, tirar ou mexer no cadastro) é conferida aqui, antes de
      // gravar, pelo cargo e não pelo "ativo": cadastro admin inativo continua sendo admin.
      const anteriorFunc = anterior as { cargo_id: string | null };
      const cargoNovo = dados.cargo_id === undefined ? anteriorFunc.cargo_id : dados.cargo_id;
      await exigirCargoPermitido(supabaseAdmin, acesso, anteriorFunc.cargo_id, cargoNovo);
    }
    const { editarCadastroEConta } = await import('./cadastro-identidade.server');
    // O login (CPF/telefone) da conta ligada muda junto: mesma regra do reset de senha. O
    // cargo do cadastro de funcionário entra na decisão (N1: cargo admin torna o alvo admin).
    const cargoId = data.tabela === 'funcionarios' ? (anterior as { cargo_id: string | null }).cargo_id : null;
    await editarCadastroEConta(supabaseAdmin, data.tabela, anterior, dados,
      (conta) => exigirPodeAlterarConta(supabaseAdmin, acesso, conta, { doCadastroDaLoja: true, cargoId }));
    return { ok: true };
  });

/**
 * Cria uma conta de auth (email sintético baseado no CPF) com senha provisória individual e
 * a liga ao cadastro (funcionário ou cliente) já salvo na loja ativa.
 * Disponível apenas para admin/gerente; gerente não cria acesso de Diretor.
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
    const acesso = await exigirNivel(context.supabase, "gerente", context.userId);
    if (data.role === "admin" && !acesso.master && acesso.nivel !== "admin") throw new Error(MSG_SEM_PERMISSAO);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { criarAcessoNoServidor } = await import("./criar-acesso.server");
    return criarAcessoNoServidor(supabaseAdmin, acesso, data);
  });

/**
 * "Adicionar celular ao acesso" (pessoa que trocou de número): acrescenta o celular em
 * app_metadata.telefones da conta ligada a um cadastro da loja ativa. Master, admin ou gerente
 * (podeAdicionarCelular: gerente não altera conta admin; só o Master altera a dele); auditado
 * só com os 4 últimos dígitos.
 * Regras em celular-acesso.server.
 */
export const adicionarCelularAoAcesso = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({
    tabela: z.enum(["clientes", "funcionarios"]),
    cadastroId: z.string().uuid(),
    celular: z.string().min(1),
  }))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { adicionarCelularAoAcessoNoServidor } = await import("./celular-acesso.server");
    return adicionarCelularAoAcessoNoServidor(context.supabase, supabaseAdmin, context.userId, data,
      (conta, cadastro, acesso) => exigirPodeAdicionarCelular(supabaseAdmin, acesso, conta,
        { doCadastroDaLoja: true, cargoId: data.tabela === "funcionarios" ? cadastro.cargo_id ?? null : null }));
  });

/**
 * Reseta a senha do usuário para uma provisória individual e força troca no próximo login.
 * Alcança só a pessoa cadastrada NA LOJA ATIVA: as contas ligadas aos cadastros dela nesta
 * loja (funcionário ou cliente) e as contas dos CPFs/celulares desses cadastros que também
 * pertencem a esta loja. Gerente não reseta admin; ninguém reseta o Master, só ele mesmo.
 */
export const resetarSenhaUsuario = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({
    cpf: z.string().regex(/^\d{11}$/).optional().or(z.literal("")),
    telefone: z.string().optional(),
  }))
  .handler(async ({ data, context }) => {
    const acesso = await exigirNivel(context.supabase, "gerente", context.userId);
    const depId = acesso.depositoId;

    const cpf = (data.cpf ?? "").replace(/\D/g, "");
    const celular = (data.telefone ?? "").replace(/\D/g, "");
    if (!cpf && celular.length < 10) throw new Error("Informe o CPF ou o celular do usuário.");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // R23: CPF e celular comparados só pelos dígitos (cadastro antigo pode estar formatado).
    const [idsClientes, idsEquipe] = await Promise.all([
      cadastrosPorIdentificador(supabaseAdmin, "clientes", [depId], cpf ? [cpf] : [], [celular]),
      cadastrosPorIdentificador(supabaseAdmin, "funcionarios", [depId], cpf ? [cpf] : [], [celular]),
    ]);
    const [clientesR, equipeR] = await Promise.all([
      idsClientes.length
        ? supabaseAdmin.from("clientes").select("cpf, telefone, whatsapp, portal_usuario_id, deposito_id").eq("deposito_id", depId).in("id", idsClientes)
        : Promise.resolve({ data: [], error: null }),
      idsEquipe.length
        ? supabaseAdmin.from("funcionarios").select("cpf, telefone, whatsapp, user_id, deposito_id, cargo_id").eq("deposito_id", depId).in("id", idsEquipe)
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (clientesR.error || equipeR.error) throw new Error("Não foi possível localizar o cadastro do usuário.");
    const cadastros = [
      ...(clientesR.data ?? []).map((row) => ({ row, equipe: false, cargoId: null as string | null })),
      ...(equipeR.data ?? []).map((row) => ({ row, equipe: true, cargoId: row.cargo_id })),
    ];
    if (!cadastros.length) throw new Error("Usuário não encontrado neste estabelecimento.");

    // Contas ligadas aos cadastros desta loja (ou achadas por qualquer identificador do
    // cadastro, CPF, telefone ou whatsapp, e já ligadas a ela), cada uma com o cargo do
    // cadastro de onde veio (N1: cadastro com cargo admin torna o alvo admin).
    const { contasDoCadastro } = await import("./cadastro-identidade.server");
    const contas = new Set<string>();
    const origens: Array<{ conta: string; cargoId: string | null }> = [];
    const cpfs = new Set<string>(cpf ? [cpf] : []);
    const celulares = new Set<string>(celular.length >= 10 ? [celular] : []);
    for (const { row, equipe, cargoId } of cadastros) {
      for (const conta of await contasDoCadastro(supabaseAdmin, row, equipe)) {
        contas.add(conta);
        origens.push({ conta, cargoId });
      }
      const c = String(row.cpf ?? "").replace(/\D/g, "");
      if (c.length === 11) cpfs.add(c);
      for (const v of [row.telefone, row.whatsapp]) {
        const d = String(v ?? "").replace(/\D/g, "");
        if (d.length >= 10) celulares.add(d);
      }
    }
    const emails = [
      ...[...cpfs].map((c) => emailDeIdentificador(c, "cpf")),
      ...[...celulares].map((t) => emailDeIdentificador(t, "telefone")),
    ];
    const { data: perfis, error: perfisError } = await supabaseAdmin.from("profiles").select("id").in("email", emails);
    if (perfisError) throw new Error("Não foi possível localizar a conta do usuário.");
    // Contas resolvidas dos cadastros desta loja são da loja (R18). As demais achadas pelo
    // identificador entram só se têm identidade nela; as que só a têm na lista são puladas.
    const resolvidas = [...contas];
    const candidatos = (perfis ?? []).map((p) => p.id).filter((id) => !contas.has(id));
    const comIdentidade = await contasComIdentidadeNaLoja(supabaseAdmin, depId, candidatos);
    if (!resolvidas.length && !comIdentidade.length) throw new Error("Usuário não possui conta de acesso.");

    for (const { conta, cargoId } of origens) await exigirPodeAlterarConta(supabaseAdmin, acesso, conta, { doCadastroDaLoja: true, cargoId });
    for (const conta of comIdentidade) await exigirPodeAlterarConta(supabaseAdmin, acesso, conta, { doCadastroDaLoja: false });
    const usuarios = [...resolvidas, ...comIdentidade].map((id) => ({ id }));

    const { redefinirAcessosProvisorios } = await import('./senha-provisoria.server');
    const senhaProvisoria = await redefinirAcessosProvisorios(supabaseAdmin, usuarios);

    await auditar(supabaseAdmin, depId, context.userId,
      "reset_senha", "acesso", `Senha do usuário ${cpf ? `de CPF ${cpf}` : `de celular ${celular}`} resetada para a senha inicial.`, usuarios[0].id);

    return { ok: true, contas: usuarios.length, senhaProvisoria };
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
    // Regra forte para quem é da equipe (cadastro de funcionário ativo em alguma loja) ou Master.
    const { temCadastroDeEquipe } = await import("./acesso.server");
    const { supabaseAdmin: admin } = await import("@/integrations/supabase/client.server");
    const isStaff = await temCadastroDeEquipe(admin, userId);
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
 * Exclui o cadastro (funcionário ou cliente) da loja ativa e, se a conta não tiver mais
 * vínculo nenhum, a conta de auth. Só admin ou gerente; mesma regra de conta do reset.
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
    const acesso = await exigirNivel(context.supabase, "gerente", context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Só age no estabelecimento ativo de quem está excluindo — os outros estabelecimentos não são afetados.
    const depId = acesso.depositoId;

    const tabela = data.funcionarioId ? 'funcionarios' : 'clientes';
    const id = data.funcionarioId || data.clienteId;
    if (!id) throw new Error('Informe o cadastro a excluir.');
    const { data: registro, error: registroError } = await context.supabase.from(tabela).select('*').eq('id', id).eq('deposito_id', depId).single();
    if (registroError || !registro) throw new Error('Cadastro não encontrado neste estabelecimento.');
    if (tabela === 'funcionarios') {
      // Excluir o cadastro de um admin (ativo ou não) é tirar o cargo admin: só admin ou Master.
      await exigirCargoPermitido(supabaseAdmin, acesso, (registro as { cargo_id: string | null }).cargo_id, null);
    }
    // R22: só a conta que é identidade do cadastro (vínculo ou e-mail do próprio CPF) entra na
    // exclusão; R16: conta ligada também a outra loja → só desvincula.
    const { excluirCadastroDaLoja } = await import('./cadastro-identidade.server');
    const cargoId = tabela === 'funcionarios' ? (registro as { cargo_id: string | null }).cargo_id : null;
    // D3: cliente com histórico de fiado ou de compras é desativado em vez de apagado.
    const { desativado, mensagem } = await excluirCadastroDaLoja(supabaseAdmin, {
      tabela, registro, depositoId: depId, chamadorId: context.userId,
      conferirConta: (userId) => exigirPodeExcluirCadastro(supabaseAdmin, acesso, userId, { doCadastroDaLoja: true, cargoId }),
    });

    const alvo = data.funcionarioId ? "funcionário" : data.clienteId ? "cliente" : "usuário";
    await auditar(supabaseAdmin, depId, context.userId, desativado ? "desativacao_cliente" : "exclusao_usuario", "profiles",
      desativado
        ? `Cadastro de cliente${data.cpf ? ` (CPF ${data.cpf})` : ""} desativado em vez de excluído: tem histórico de fiado ou de compras.`
        : `Cadastro de ${alvo}${data.cpf ? ` (CPF ${data.cpf})` : ""} excluído deste estabelecimento.`,
      data.funcionarioId ?? data.clienteId ?? null, { cpf: data.cpf ?? null, desativado });

    return { ok: true, desativado, mensagem };
  });
