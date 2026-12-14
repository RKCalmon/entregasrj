import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { emailDeIdentificador } from "./auth-login.shared";
import { MSG_SEM_PERMISSAO, mesclarTelefones } from "./acesso.shared";
import { cadastrosPorIdentificador, contasComIdentidadeNaLoja, exigirCargoPermitido, exigirContaParaCargoAdmin, exigirCpfSemCargoAdmin, exigirNivel, exigirPodeAlterarConta, exigirPodeAtribuirCargo, exigirPodeExcluirCadastro, nivelDoCargo } from "./acesso.server";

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
    const depAtual = acesso.depositoId;

    // Cadastros da loja ativa que vão receber a conta: achados ANTES de criar a conta ou de
    // devolver senha. Cadastro de funcionário com cargo admin só por admin ou Master (o rótulo
    // "role" vindo da tela não decide nada).
    const filtroCadastro = cpf ? `cpf.eq.${cpf}` : `telefone.eq.${celular},whatsapp.eq.${celular}`;
    let alvos: string[];
    // Celulares desses cadastros: conferidos contra a conta que já existe (I2) ou gravados na
    // conta nova (app_metadata.telefones, I1).
    let celularesDosAlvos: Array<{ telefone: string | null; whatsapp: string | null }> = [];
    let cargoAdmin = false;
    if (data.role === 'cliente') {
      const { data: rows, error: rowsError } = await supabaseAdmin.from('clientes').select('id, telefone, whatsapp').eq('deposito_id', depAtual).or(filtroCadastro);
      if (rowsError) throw new Error('Não foi possível localizar o cadastro.');
      alvos = (rows ?? []).map((r) => r.id);
      celularesDosAlvos = rows ?? [];
    } else {
      const { data: rows, error: rowsError } = await supabaseAdmin.from('funcionarios').select('id, cargo_id, telefone, whatsapp').eq('deposito_id', depAtual).or(filtroCadastro);
      if (rowsError) throw new Error('Não foi possível localizar o cadastro.');
      for (const row of rows ?? []) {
        // Pelo cargo, ativo ou não (como o gatilho do banco).
        const nivelCargo = await nivelDoCargo(supabaseAdmin, depAtual, row.cargo_id);
        exigirPodeAtribuirCargo(acesso, null, nivelCargo);
        if (nivelCargo === 'admin') cargoAdmin = true;
      }
      alvos = (rows ?? []).map((r) => r.id);
      celularesDosAlvos = rows ?? [];
    }
    if (!alvos.length) throw new Error("Cadastro não encontrado neste estabelecimento. Salve o cadastro antes de criar o acesso.");

    const identificador = cpf || celular;
    const email = emailDeIdentificador(identificador, cpf ? "cpf" : "telefone");

    // Se a pessoa já tem conta (cadastrada em outro estabelecimento), reaproveita o acesso
    let userId: string | null = null;
    if (cpf) {
      const { data: existente, error: existenteError } = await supabaseAdmin
        .from("profiles")
        .select("id")
        .eq("cpf", cpf)
        .maybeSingle();
      // Sem conferir, um erro aqui viraria "não tem conta" e criaria uma segunda conta.
      if (existenteError) throw new Error("Não foi possível conferir se a pessoa já tem acesso. Tente novamente.");
      userId = (existente?.id as string | undefined) ?? null;
    }
    const { exigirCelularDoCadastroNaConta } = await import("./cadastro-identidade.server");
    // I2 (D1): o CPF sozinho não prova que a conta que já existe é desta pessoa. Cada cadastro
    // que vai recebê-la precisa não ter celular ou ter um celular da conta (login ou
    // app_metadata.telefones); senão recusa ("Este CPF já tem um acesso com outro celular"),
    // sem ligar nada.
    if (userId) await exigirCelularDoCadastroNaConta(supabaseAdmin, userId, celularesDosAlvos);

    let senhaProvisoria: string | null = null;
    let novaConta: string | null = null;
    if (!userId) {
      // CPF de cadastro admin desta loja (ativo ou não): conta nova só por admin ou Master.
      if (cpf) await exigirCpfSemCargoAdmin(supabaseAdmin, acesso, cpf);
      const { criarAcessoProvisorio } = await import("./senha-provisoria.server");
      const { data: created, error, senhaProvisoria: novaSenha } = await criarAcessoProvisorio(supabaseAdmin, {
        email,
        email_confirm: true,
        // I1: celulares da conta nova (app_metadata: só o servidor grava), o informado aqui e os
        // dos cadastros que vão recebê-la. São eles que provam, com o CPF, os cadastros desta
        // pessoa nas outras lojas.
        app_metadata: {
          telefones: mesclarTelefones([celular], celularesDosAlvos.flatMap((r) => [r.telefone, r.whatsapp])),
        },
        // Nível e loja não vêm dos metadados (o handle_new_user os ignora): são gravados abaixo.
        user_metadata: {
          nome: data.nome,
          cpf: cpf || null,
          telefone: celular || null,
          must_change_password: true,
        },
      });
      if (error && !error.message.toLowerCase().includes("already")) {
        throw new Error(error.message);
      }
      senhaProvisoria = novaSenha;
      userId = created?.user?.id ?? null;
      novaConta = userId;

      if (!userId) {
        // Conta existe no auth mas sem profile: localiza pelo e-mail
        const { data: list } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 1000 });
        userId = list?.users.find((u) => u.email?.toLowerCase() === email)?.id ?? null;
        // I2: a conta que já existia no Auth passa pela mesma conferência do celular.
        if (userId) await exigirCelularDoCadastroNaConta(supabaseAdmin, userId, celularesDosAlvos);
      }

      // O handle_new_user não copia o CPF dos metadados: o servidor grava no perfil quando ele
      // está vazio (conta nova ou já existente no Auth) e recusa um CPF diferente.
      if (userId && cpf) {
        const { garantirCpfDoPerfil } = await import("./cadastro-identidade.server");
        try { await garantirCpfDoPerfil(supabaseAdmin, userId, cpf); }
        catch (e) {
          if (novaConta) await supabaseAdmin.auth.admin.deleteUser(novaConta);
          throw e;
        }
      }
    }

    if (!userId) throw new Error("Não foi possível criar o acesso deste usuário.");
    const contaId = userId;
    // Conta reaproveitada nunca recebe senha daqui (senhaProvisoria fica nula): o gerente só a
    // liga a este cadastro. Se ela já está ligada a outra loja, só o Master redefine (R14).
    // Exceção (R19): cadastro com cargo admin ligado a conta existente que não é de equipe em
    // nenhuma loja. Só o Master liga, e a senha é redefinida (a de antes pode ter passado por
    // gerente ou por cliente).
    const { redefinirSenha } = cargoAdmin && !novaConta
      ? await exigirContaParaCargoAdmin(supabaseAdmin, acesso, contaId)
      : { redefinirSenha: false };

    // Liga a conta aos cadastros já conferidos acima (é ele que dá o nível: cliente ou o
    // cargo), vincula à loja e, se for o caso, redefine a senha. Qualquer falha desfaz tudo:
    // cadastros voltam ao vínculo de antes, o vínculo criado sai e a conta nova é apagada.
    const { ligarContaAosCadastros } = await import("./cadastro-identidade.server");
    const ligacao = await ligarContaAosCadastros(supabaseAdmin, {
      tabela: data.role === 'cliente' ? 'clientes' : 'funcionarios', depositoId: depAtual, ids: alvos,
      contaId, novaConta, redefinirSenha,
    });
    if (ligacao.senhaProvisoria) senhaProvisoria = ligacao.senhaProvisoria;

    await auditar(supabaseAdmin, depAtual, context.userId, "criacao_usuario", "profiles",
      `Usuário ${data.nome} (${cpf ? `CPF ${cpf}` : `celular ${celular}`}) cadastrado com perfil ${data.role}.`, userId, { cpf: cpf || null, telefone: celular || null, role: data.role });

    return { userId, senhaProvisoria };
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
