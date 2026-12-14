import { mesclarTelefones } from "./acesso.shared";
import { exigirNivel, type AcessoLoja } from "./acesso.server";

export const MSG_SEM_ACESSO_LIGADO = "Este cadastro ainda não tem um acesso ligado nesta loja.";

/**
 * "Adicionar celular ao acesso" (I1, pessoa que trocou de número): acrescenta um celular em
 * app_metadata.telefones da conta, só dígitos, com DDD, sem repetir. É contra essa lista (e o
 * celular do login) que o CPF dos cadastros dela nas outras lojas é conferido (D1).
 * - Quem: Master, ou gerente/admin da loja ativa (exigirNivel 'gerente');
 * - qual conta: só a que é identidade de um cadastro DESTA loja: clientes.portal_usuario_id, ou
 *   funcionarios.user_id de um funcionário ativo. Cadastro sem acesso ligado, ou de outra loja,
 *   é recusado. `conferirConta` (exigirPodeAdicionarCelular) barra gerente mexendo na conta
 *   de um admin e qualquer um, menos o Master, na conta do Master;
 * - auditoria (registrar_auditoria): quem, qual conta e só os 4 últimos dígitos.
 */
export async function adicionarCelularAoAcessoNoServidor(
  supabase: any, admin: any, userId: string,
  data: { tabela: "clientes" | "funcionarios"; cadastroId: string; celular: string },
  conferirConta: (conta: string, cadastro: any, acesso: AcessoLoja) => Promise<void>,
): Promise<{ adicionado: boolean }> {
  const acesso = await exigirNivel(supabase, "gerente", userId);
  const celular = String(data.celular ?? "").replace(/\D/g, "");
  if (celular.length < 10 || celular.length > 11) throw new Error("Informe o celular com DDD.");

  const equipe = data.tabela === "funcionarios";
  const { data: cadastro, error } = await admin.from(data.tabela)
    .select(equipe ? "id, deposito_id, user_id, ativo, cargo_id" : "id, deposito_id, portal_usuario_id")
    .eq("id", data.cadastroId).eq("deposito_id", acesso.depositoId).maybeSingle();
  if (error) throw new Error("Não foi possível localizar o cadastro. Tente novamente.");
  const conta: string | null = !cadastro ? null : equipe ? (cadastro.ativo === true ? cadastro.user_id : null) : cadastro.portal_usuario_id;
  if (!conta) throw new Error(MSG_SEM_ACESSO_LIGADO);
  await conferirConta(conta, cadastro, acesso);

  const { data: auth, error: authError } = await admin.auth.admin.getUserById(conta);
  if (authError || !auth?.user) throw new Error("Não foi possível localizar a conta deste cadastro.");
  const appMetadata = auth.user.app_metadata ?? {};
  const atuais = mesclarTelefones(Array.isArray(appMetadata.telefones) ? appMetadata.telefones : []);
  if (atuais.includes(celular)) return { adicionado: false };

  const { error: updateError } = await admin.auth.admin.updateUserById(conta, {
    app_metadata: { ...appMetadata, telefones: [...atuais, celular] },
  });
  if (updateError) throw new Error("Não foi possível adicionar o celular ao acesso. Tente novamente.");

  const final = celular.slice(-4);
  const { error: auditError } = await admin.rpc("registrar_auditoria", {
    _deposito_id: acesso.depositoId,
    _user_id: acesso.userId,
    _acao: "celular_adicionado_ao_acesso",
    _entidade: "profiles",
    _descricao: `Celular final ${final} adicionado ao acesso.`,
    _registro_id: conta,
    _valor: null,
    _detalhes: { final, tabela: data.tabela, cadastro_id: data.cadastroId },
  });
  if (auditError) throw new Error("O celular foi adicionado, mas não foi possível registrar a auditoria. Avise o administrador.");
  return { adicionado: true };
}
