import { mesclarTelefones } from "./acesso.shared";
import { exigirContaParaCargoAdmin, exigirCpfSemCargoAdmin, exigirPodeAtribuirCargo, nivelDoCargo, type AcessoLoja } from "./acesso.server";
import { auditar } from "./auditoria.server";
import { emailDeIdentificador } from "./auth-login.shared";

/** Dados de criarUsuarioAuth (usuarios.functions.ts), já validados pelo inputValidator. */
export type DadosCriarAcesso = { cpf?: string; telefone?: string; nome: string; role: "admin" | "manager" | "staff" | "cliente" };

/**
 * Corpo de criarUsuarioAuth, depois de exigirNivel (gerente) e da regra do papel admin: cria a
 * conta (ou reaproveita a da mesma pessoa, I2) e a liga aos cadastros da loja ativa.
 */
export async function criarAcessoNoServidor(admin: any, acesso: AcessoLoja, data: DadosCriarAcesso) {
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
    const { data: rows, error: rowsError } = await admin.from('clientes').select('id, telefone, whatsapp').eq('deposito_id', depAtual).or(filtroCadastro);
    if (rowsError) throw new Error('Não foi possível localizar o cadastro.');
    alvos = (rows ?? []).map((r: { id: string }) => r.id);
    celularesDosAlvos = rows ?? [];
  } else {
    const { data: rows, error: rowsError } = await admin.from('funcionarios').select('id, cargo_id, telefone, whatsapp').eq('deposito_id', depAtual).or(filtroCadastro);
    if (rowsError) throw new Error('Não foi possível localizar o cadastro.');
    for (const row of rows ?? []) {
      // Pelo cargo, ativo ou não (como o gatilho do banco).
      const nivelCargo = await nivelDoCargo(admin, depAtual, row.cargo_id);
      exigirPodeAtribuirCargo(acesso, null, nivelCargo);
      if (nivelCargo === 'admin') cargoAdmin = true;
    }
    alvos = (rows ?? []).map((r: { id: string }) => r.id);
    celularesDosAlvos = rows ?? [];
  }
  if (!alvos.length) throw new Error("Cadastro não encontrado neste estabelecimento. Salve o cadastro antes de criar o acesso.");

  const identificador = cpf || celular;
  const email = emailDeIdentificador(identificador, cpf ? "cpf" : "telefone");

  // Se a pessoa já tem conta (cadastrada em outro estabelecimento), reaproveita o acesso
  let userId: string | null = null;
  if (cpf) {
    const { data: existente, error: existenteError } = await admin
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
  if (userId) await exigirCelularDoCadastroNaConta(admin, userId, celularesDosAlvos);

  let senhaProvisoria: string | null = null;
  let novaConta: string | null = null;
  if (!userId) {
    // CPF de cadastro admin desta loja (ativo ou não): conta nova só por admin ou Master.
    if (cpf) await exigirCpfSemCargoAdmin(admin, acesso, cpf);
    const { criarAcessoProvisorio } = await import("./senha-provisoria.server");
    const { data: created, error, senhaProvisoria: novaSenha } = await criarAcessoProvisorio(admin, {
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
      const { data: list } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
      userId = list?.users.find((u: { id: string; email?: string | null }) => u.email?.toLowerCase() === email)?.id ?? null;
      // I2: a conta que já existia no Auth passa pela mesma conferência do celular.
      if (userId) await exigirCelularDoCadastroNaConta(admin, userId, celularesDosAlvos);
    }

    // O handle_new_user não copia o CPF dos metadados: o servidor grava no perfil quando ele
    // está vazio (conta nova ou já existente no Auth) e recusa um CPF diferente.
    if (userId && cpf) {
      const { garantirCpfDoPerfil } = await import("./cadastro-identidade.server");
      try { await garantirCpfDoPerfil(admin, userId, cpf); }
      catch (e) {
        if (novaConta) await admin.auth.admin.deleteUser(novaConta);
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
    ? await exigirContaParaCargoAdmin(admin, acesso, contaId)
    : { redefinirSenha: false };

  // Liga a conta aos cadastros já conferidos acima (é ele que dá o nível: cliente ou o
  // cargo), vincula à loja e, se for o caso, redefine a senha. Qualquer falha desfaz tudo:
  // cadastros voltam ao vínculo de antes, o vínculo criado sai e a conta nova é apagada.
  const { ligarContaAosCadastros } = await import("./cadastro-identidade.server");
  const ligacao = await ligarContaAosCadastros(admin, {
    tabela: data.role === 'cliente' ? 'clientes' : 'funcionarios', depositoId: depAtual, ids: alvos,
    contaId, novaConta, redefinirSenha,
  });
  if (ligacao.senhaProvisoria) senhaProvisoria = ligacao.senhaProvisoria;

  await auditar(admin, depAtual, acesso.userId, "criacao_usuario", "profiles",
    `Usuário ${data.nome} (${cpf ? `CPF ${cpf}` : `celular ${celular}`}) cadastrado com perfil ${data.role}.`, userId, { cpf: cpf || null, telefone: celular || null, role: data.role });

  return { userId, senhaProvisoria };
}
