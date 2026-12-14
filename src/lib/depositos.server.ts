// Mantido por compatibilidade de import: a conferência do Master mora em acesso.server.
export { exigirMaster } from "./acesso.server";
import { identidadeDaConta, mesclarTelefones, telefonesDoUsuarioAuth } from "./acesso.shared";
import { cadastrosDoCliente, type CadastroCliente } from "./vinculo-cliente.shared";

/**
 * Corpo de sincronizarDepositosCliente (depositos.functions.ts): vincula a conta, só como
 * CLIENTE, às lojas onde ela tem cadastro, e devolve os ids das lojas. A identidade da conta é
 * lida por identidadeDaConta, a mesma regra de atualizar_meu_cadastro e contaConfereComCadastro:
 * CPF do perfil ou, sem ele, o do e-mail de login; sem CPF, o celular do login.
 * - liga à conta (portal_usuario_id) só o cadastro que bate direto com essa identidade; pelo
 *   CPF, só se o celular do cadastro também é da conta ou se ele não tem celular (D1,
 *   telefonesDaConta); com outro celular, o cadastro não é ligado, nem listado, nem usado no
 *   segundo salto;
 * - o achado só pelo celular de outro cadastro (segundo salto) entra apenas na lista de lojas
 *   (usuario_depositos), sem nível (R15);
 * - cadastros de outra conta, ou com outro CPF, não são tomados.
 */
export async function sincronizarLojasDaConta(admin: any, userId: string, conta: { email?: string | null; cpf?: string | null }): Promise<{ depositos: string[] }> {
  const { cpf, celular } = identidadeDaConta(conta);
  const CAMPOS = "id, deposito_id, cpf, telefone, whatsapp, portal_usuario_id, ativo";
  let porCpf: CadastroCliente[] = [];
  let celularLogin: string | null = null;

  if (cpf) {
    const { data, error } = await admin
      .from("clientes")
      .select(CAMPOS)
      .or(`cpf.eq.${cpf},portal_usuario_id.eq.${userId}`);
    if (error) throw new Error(error.message);
    porCpf = data ?? [];
  } else {
    // Cliente sem CPF: a conta é identificada pelo celular (email tel<celular>@gestao.local)
    if (!celular) return { depositos: [] as string[] };
    celularLogin = celular;
    const { data, error } = await admin
      .from("clientes")
      .select(CAMPOS)
      .or(`portal_usuario_id.eq.${userId},telefone.eq.${celular},whatsapp.eq.${celular}`);
    if (error) throw new Error(error.message);
    porCpf = data ?? [];
  }

  // D1/I1: celulares da conta = o do login e os de app_metadata.telefones (só o servidor grava).
  const telefones = await telefonesDaConta(admin, userId, celularLogin);
  const identidade = { userId, cpf: cpf || null, celularLogin, telefones };
  const recusados = new Set(cadastrosDoCliente(porCpf, identidade).recusados);

  // Um mesmo cliente pode usar celulares diferentes em estabelecimentos diferentes:
  // reunimos os números dos cadastros dele e procuramos os demais estabelecimentos
  // (sem os cadastros recusados pelo D1: o celular de um estranho não puxa loja nenhuma).
  const celulares = new Set<string>();
  for (const r of porCpf) {
    if (recusados.has(r.id)) continue;
    for (const valor of [r.telefone, r.whatsapp]) {
      const digitos = String(valor ?? "").replace(/\D/g, "");
      if (digitos.length >= 10) celulares.add(digitos);
    }
  }
  const cadastros = new Map(porCpf.map((r) => [r.id, r]));
  if (celulares.size) {
    const filtro = [...celulares].flatMap((c) => [`telefone.eq.${c}`, `whatsapp.eq.${c}`]).join(",");
    const { data: porCelular, error } = await admin
      .from("clientes")
      .select(CAMPOS)
      .or(filtro);
    if (error) throw new Error(error.message);
    for (const r of porCelular ?? []) cadastros.set(r.id, r);
  }

  const { ligar: livres, lojas: lista } = cadastrosDoCliente([...cadastros.values()], identidade);

  // Liga só os cadastros que batem direto com a conta (é o que dá o nível cliente na loja).
  if (livres.length) {
    const { error } = await admin
      .from("clientes")
      .update({ portal_usuario_id: userId })
      .in("id", livres)
      .is("portal_usuario_id", null);
    if (error) throw new Error("Não foi possível vincular seus cadastros. Tente novamente.");
  }

  if (lista.length) {
    // Só grava os vínculos que ainda faltam, em vez de regravar todos a cada acesso.
    const { data: existentes, error: existentesError } = await admin
      .from("usuario_depositos")
      .select("deposito_id")
      .eq("user_id", userId);
    if (existentesError) throw new Error("Não foi possível conferir seus estabelecimentos.");
    const ja = new Set((existentes ?? []).map((r: { deposito_id: string }) => String(r.deposito_id)));
    const faltam = lista.filter((d) => !ja.has(d));
    if (faltam.length) {
      const { error } = await admin
        .from("usuario_depositos")
        .upsert(faltam.map((deposito_id) => ({ user_id: userId, deposito_id })), { onConflict: "user_id,deposito_id", ignoreDuplicates: true });
      if (error) throw new Error("Não foi possível vincular seus estabelecimentos. Tente novamente.");
    }
  }
  return { depositos: lista };
}

/**
 * D1/I1: celulares que são da própria conta, só dígitos (R23), lidos só de dados que o servidor
 * controla: o do login (conta por celular, tel<celular>@) e `app_metadata.telefones` no Auth
 * (telefonesDoUsuarioAuth). Os telefones dos cadastros (clientes e funcionarios) NÃO contam: o
 * cliente edita os dele (atualizar_meu_cadastro) e a equipe edita os da loja, então um celular
 * posto ali não pode ampliar as lojas que a conta reivindica. É contra esta lista que o CPF de
 * um cadastro é conferido antes de ligá-lo à conta (sincronização, aviso, edição e "criar
 * acesso" da equipe) ou de reaproveitar a conta (cadastro público). Erro do Auth é erro.
 */
export async function telefonesDaConta(admin: any, userId: string, celularLogin: string | null): Promise<string[]> {
  const { data, error } = await admin.auth.admin.getUserById(userId);
  if (error || !data?.user) throw new Error("Não foi possível conferir seus cadastros. Tente novamente.");
  return mesclarTelefones([celularLogin], telefonesDoUsuarioAuth(data.user));
}
