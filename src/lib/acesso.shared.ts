/** Nível de acesso de uma pessoa numa loja (public.nivel_acesso; nulo = nenhum acesso). */
export type Nivel = "admin" | "gerente" | "equipe" | "entregador" | "cliente";

/** Texto único de permissão negada (o banco usa o mesmo, com ERRCODE 42501). */
export const MSG_SEM_PERMISSAO = "Você não tem permissão para isso.";

const NIVEIS: readonly Nivel[] = ["admin", "gerente", "equipe", "entregador", "cliente"];

/** Converte o valor vindo do banco em Nivel; qualquer outro valor vira nulo (sem acesso). */
export function nivelDe(valor: unknown): Nivel | null {
  return NIVEIS.includes(valor as Nivel) ? (valor as Nivel) : null;
}

/**
 * Confere se o nível na loja ativa atende ao exigido.
 * "gerente" = admin ou gerente; "equipe" = admin, gerente ou equipe. O Master sempre atende.
 */
export function nivelAtende(nivel: Nivel | null, exigido: "equipe" | "gerente", master: boolean): boolean {
  if (master) return true;
  if (exigido === "gerente") return nivel === "admin" || nivel === "gerente";
  return nivel === "admin" || nivel === "gerente" || nivel === "equipe";
}

/**
 * Quem pode trocar o acesso (senha, login ou conta) de outra pessoa:
 * - o Master, e qualquer conta ligada a outra loja além da ativa (vínculo, funcionário ativo
 *   ou cadastro de cliente), só pelo Master: a conta é uma só e abre as outras lojas também
 *   (R14; vale inclusive para cliente de várias lojas);
 * - os demais só na mesma loja, por admin (ou Master) ou gerente; gerente não alcança admin.
 */
export function podeResetarSenha(
  chamador: { nivel: Nivel | null; master: boolean },
  alvo: { nivel: Nivel | null; master: boolean; mesmaLoja: boolean; ligadoEmOutraLoja?: boolean },
): boolean {
  // R18: o Master passa antes de tudo, inclusive da conferência de mesma loja.
  if (chamador.master) return true;
  if (alvo.master || alvo.ligadoEmOutraLoja) return false;
  if (!alvo.mesmaLoja) return false;
  if (chamador.nivel === "admin") return true;
  if (chamador.nivel === "gerente") return alvo.nivel !== "admin";
  return false;
}

/**
 * "Adicionar celular ao acesso" (pessoa que trocou de número): quem já passou por
 * exigirNivel('gerente') e tem a conta ligada a um cadastro da loja ativa. Diferente do reset
 * (R14), a conta ligada também a outras lojas não impede: é justamente o cliente de várias lojas
 * que perdeu uma delas. Mas a conta do Master só o Master altera, e a conta admin em alguma
 * loja, só admin ou Master.
 */
export function podeAdicionarCelular(
  chamador: { nivel: Nivel | null; master: boolean },
  alvo: { master: boolean; adminEmAlgumaLoja: boolean },
): boolean {
  if (chamador.master) return true;
  if (alvo.master) return false;
  if (chamador.nivel === "admin") return true;
  if (chamador.nivel === "gerente") return !alvo.adminEmAlgumaLoja;
  return false;
}

/**
 * Quem pode excluir o cadastro (funcionário ou cliente) desta loja ligado a uma conta (R16):
 * - conta ligada também a outra loja: a exclusão só desvincula (apaga o cadastro e o vínculo
 *   desta loja, nunca a conta nem o que é de outra loja); admin, gerente ou Master;
 * - conta só desta loja (pode ser apagada junto): a mesma regra do reset.
 * O cargo admin do cadastro é conferido à parte (podeAtribuirCargo).
 */
export function podeExcluirCadastro(
  chamador: { nivel: Nivel | null; master: boolean },
  alvo: { nivel: Nivel | null; master: boolean; mesmaLoja: boolean; ligadoEmOutraLoja: boolean },
): boolean {
  if (alvo.master) return chamador.master;
  if (alvo.ligadoEmOutraLoja) return chamador.master || chamador.nivel === "admin" || chamador.nivel === "gerente";
  return podeResetarSenha(chamador, alvo);
}

/** A conta de acesso só é apagada se era só desta loja e não restou vínculo nenhum. */
export function excluiContaDeAcesso(ligadoEmOutraLoja: boolean, restamVinculos: boolean): boolean {
  return !ligadoEmOutraLoja && !restamVinculos;
}

/**
 * Quem pode dar, trocar ou tirar um cargo (ou desligar/excluir o cadastro de funcionário):
 * quando o nível antigo ou o novo é admin, só admin da loja ou o Master (mesma regra do
 * gatilho do banco, que o servidor com chave de serviço não aciona).
 * nivelNovo nulo = cadastro desligado, excluído ou sem cargo.
 */
export function podeAtribuirCargo(
  chamador: { nivel: Nivel | null; master: boolean },
  nivelAntigo: Nivel | null,
  nivelNovo: Nivel | null,
): boolean {
  if (nivelAntigo !== "admin" && nivelNovo !== "admin") return true;
  return chamador.master || chamador.nivel === "admin";
}

/** Níveis de equipe (tudo menos cliente). */
export function ehNivelDeEquipe(nivel: Nivel | null): boolean {
  return nivel === "admin" || nivel === "gerente" || nivel === "equipe" || nivel === "entregador";
}

const digitosDe = (v: unknown) => String(v ?? "").replace(/\D/g, "");

/**
 * Identidade da CONTA, lida do mesmo jeito em todo lugar (atualizar_meu_cadastro em 0052,
 * contaConfereComCadastro, sincronizarDepositosCliente): o CPF é o do perfil ou, sem ele, o do
 * e-mail de login <cpf>@gestao.local; o celular é o do e-mail tel<dígitos>@gestao.local.
 */
export function identidadeDaConta(conta: { email?: string | null; cpf?: string | null }): { cpf: string | null; celular: string | null } {
  const email = String(conta.email ?? "").toLowerCase();
  const cpf = digitosDe(conta.cpf) || (email.match(/^(\d{11})@gestao\.local$/)?.[1] ?? "");
  const celular = email.match(/^tel(\d{10,11})@gestao\.local$/)?.[1] ?? "";
  return { cpf: cpf || null, celular: celular || null };
}

/**
 * D1/I1: celulares que provam a identidade da conta, só dígitos com DDD (R23), lidos só de dados
 * que o servidor controla: o celular do e-mail de login (tel<dígitos>@) e
 * `app_metadata.telefones` no Auth (gravado só pelo servidor: cadastro público de conta nova,
 * "criar acesso" da equipe). Nunca dos cadastros (clientes/funcionarios), que o cliente e a
 * equipe editam, nem de `user_metadata`, que o próprio usuário altera.
 */
export function telefonesDoUsuarioAuth(user: { email?: string | null; app_metadata?: any } | null | undefined): string[] {
  if (!user) return [];
  const lista = Array.isArray(user.app_metadata?.telefones) ? user.app_metadata.telefones : [];
  return mesclarTelefones([identidadeDaConta({ email: user.email }).celular], lista);
}

/** Junta listas de celulares: só dígitos, com DDD (10 ou mais dígitos), sem repetir. */
export function mesclarTelefones(...listas: unknown[][]): string[] {
  const saida = new Set<string>();
  for (const lista of listas) for (const v of lista ?? []) {
    const d = digitosDe(v);
    if (d.length >= 10) saida.add(d);
  }
  return [...saida];
}

/**
 * D1: o cadastro com o CPF da conta só é dela se não tem celular nenhum ou se o telefone ou o
 * whatsapp dele (só dígitos) é um celular da conta.
 */
export function cadastroTemCelularDaConta(cadastro: { telefone?: string | null; whatsapp?: string | null }, telefonesConta: string[]): boolean {
  const celulares = [digitosDe(cadastro.telefone), digitosDe(cadastro.whatsapp)].filter(Boolean);
  if (!celulares.length) return true;
  const daConta = new Set(telefonesConta.map(digitosDe).filter(Boolean));
  return celulares.some((c) => daConta.has(c));
}

/**
 * A conta é a pessoa do cadastro pelos identificadores DA CONTA (só dígitos, R23)? Decide se um
 * vínculo achado por busca (por exemplo, pelo CPF ou pelo celular, no aviso) pode ser gravado:
 * - cadastro com CPF: o CPF da conta (o do perfil ou, sem ele, o do e-mail de login <cpf>@) é
 *   o mesmo E (D1) o cadastro não tem celular ou um celular dele é da conta (o do login ou um
 *   de `telefones`, que vem de app_metadata.telefones: telefonesDoUsuarioAuth);
 * - cadastro sem CPF: a conta também não tem CPF e o celular de login (tel<dígitos>@) é o
 *   telefone ou o whatsapp do cadastro. Conta com CPF próprio que só divide o celular (outra
 *   pessoa da casa) não é ligada.
 */
export function contaConfereComCadastro(
  conta: { email?: string | null; cpf?: string | null; telefones?: string[] | null },
  cadastro: { cpf?: string | null; telefone?: string | null; whatsapp?: string | null },
): boolean {
  const identidade = identidadeDaConta(conta);
  const cpfConta = identidade.cpf ?? "";
  const celularConta = identidade.celular ?? "";
  const cpfCadastro = digitosDe(cadastro.cpf);
  if (cpfCadastro) {
    return cpfConta === cpfCadastro
      && cadastroTemCelularDaConta(cadastro, mesclarTelefones([celularConta], conta.telefones ?? []));
  }
  if (cpfConta || !celularConta) return false;
  return [digitosDe(cadastro.telefone), digitosDe(cadastro.whatsapp)].includes(celularConta);
}

/** Só o primeiro nome (as buscas públicas não devolvem o nome completo). */
export function primeiroNome(nome: string): string {
  return String(nome ?? "").trim().split(/\s+/)[0] ?? "";
}

/**
 * Endereço resumido das buscas públicas: "<logradouro> · <bairro>", sem número nem
 * complemento. O número que vier junto do logradouro também sai: o que vem depois da primeira
 * vírgula, de " - " ou de "nº"/"n°"/"número".
 */
export function resumirEndereco(e: { logradouro?: string | null; bairro?: string | null }): string {
  const rua = String(e.logradouro ?? "")
    .split(",")[0]
    .split(/\s+-\s+/)[0]
    .replace(/\s+(n[º°o]|n\.|num\.?|número|numero)\s*\d.*$/i, "")
    .trim();
  const bairro = String(e.bairro ?? "").trim();
  return [rua, bairro].filter(Boolean).join(" · ");
}

/** Chaves das rotas do menu da equipe (o caminho sem a barra; "/" é o painel). */
export const CHAVES_DE_MENU = [
  "painel", "caixa", "pdv", "comandas", "entregas", "minhas-entregas", "cortesias",
  "produtos", "opcoes", "categorias", "tags", "clientes", "fornecedores", "equipe", "cargos",
  "fiado", "pagamentos", "relatorios", "auditoria", "configuracoes",
] as const;

/** Gestão: só admin, gerente ou Master (seção 8 do spec; a equipe deixa de ver). */
const SO_GERENTE = new Set<string>(["equipe", "cargos", "configuracoes", "pagamentos", "auditoria", "opcoes"]);

/**
 * Itens do menu (chaves de rota) que o nível na loja ativa abre. A equipe vê a operação,
 * os cadastros e os relatórios; gerente e admin também a gestão. Entregador, cliente e quem
 * não tem nível não usam as telas da equipe (o entregador fica em /portal e /portal/entregas).
 * "Minhas entregas" só aparece para quem também é entregador (sou_entregador, em qualquer
 * loja): um caixa não é entregador.
 */
export function itensDeMenuPermitidos(nivel: Nivel | null, master: boolean, entregador = false): Set<string> {
  if (!nivelAtende(nivel, "equipe", master)) return new Set();
  const gerente = nivelAtende(nivel, "gerente", master);
  return new Set(CHAVES_DE_MENU.filter((chave) =>
    (gerente || !SO_GERENTE.has(chave)) && (chave !== "minhas-entregas" || entregador)));
}

/** Chave do menu de um caminho ("/" → painel); nulo quando o caminho não é do menu da equipe. */
export function chaveDaRota(pathname: string): string | null {
  const primeira = String(pathname ?? "").split("/").filter(Boolean)[0] ?? "painel";
  return (CHAVES_DE_MENU as readonly string[]).includes(primeira) ? primeira : null;
}

/** O nível abre esta rota? Caminhos fora do menu da equipe (portal, trocar senha…) passam. */
export function rotaPermitida(pathname: string, nivel: Nivel | null, master: boolean, entregador = false): boolean {
  const chave = chaveDaRota(pathname);
  return chave === null || itensDeMenuPermitidos(nivel, master, entregador).has(chave);
}

/** Rótulos do campo "Nível de acesso" da tela Cargos. */
export const ROTULO_NIVEL: Record<Nivel, string> = {
  admin: "Admin", gerente: "Gerente", equipe: "Equipe", entregador: "Entregador", cliente: "Cliente",
};

/**
 * Níveis que a tela Cargos oferece. "Admin" só para admin da loja ou Master: com gerente, o
 * gatilho do banco (R13) recusaria com 42501. Cliente nunca é nível de cargo.
 */
export function niveisDeCargoOferecidos(nivel: Nivel | null, master: boolean): Nivel[] {
  const base: Nivel[] = ["gerente", "equipe", "entregador"];
  return master || nivel === "admin" ? ["admin", ...base] : base;
}

/**
 * Nome de quem abriu ou fechou o caixa. Sem nome visível (perfil e equipe_resumo), mostra
 * um rótulo neutro: "Master" ou "Ex-funcionário" (cadastro de equipe que já não existe).
 */
export function rotuloOperador(nome: string | null | undefined, master: boolean): string {
  const limpo = String(nome ?? "").trim();
  if (limpo) return limpo;
  return master ? "Master" : "Ex-funcionário";
}

/**
 * Para onde vai quem escolheu uma loja (R33). Equipe da loja escolhida (ou Master) vai ao
 * painel, mesmo sendo entregador em outra; o entregador que não é equipe nela vai fazer o
 * pedido. Nível desconhecido (undefined: a consulta falhou) e cliente vão a "/", e o layout
 * leva cada um à tela certa pelo nível da loja nova.
 */
export function destinoAposEscolherLoja(e: { nivelNaLoja: Nivel | null | undefined; master: boolean; entregador: boolean }): "/" | "/portal/pedido" {
  if (e.master || e.nivelNaLoja === undefined) return "/";
  if (nivelAtende(e.nivelNaLoja, "equipe", false)) return "/";
  return e.entregador ? "/portal/pedido" : "/";
}

/**
 * Quem está em mais de uma loja e ainda não escolheu precisa escolher. Só o entregador que não
 * é equipe em nenhuma das lojas dele fica sem escolher (escolhe ao fazer pedido). Nível
 * desconhecido conta como equipe: escolher a loja nunca expõe nada.
 */
export function precisaEscolherLoja(e: {
  quantidade: number; temAtual: boolean; entregador: boolean; master: boolean; niveis: Array<Nivel | null | undefined>;
}): boolean {
  if (e.quantidade <= 1 || e.temAtual) return false;
  const equipeEmAlguma = e.master || e.niveis.some((n) => n === undefined || nivelAtende(n, "equipe", false));
  return !e.entregador || equipeEmAlguma;
}
