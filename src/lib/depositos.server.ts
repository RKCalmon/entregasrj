// Mantido por compatibilidade de import: a conferência do Master mora em acesso.server.
export { exigirMaster } from "./acesso.server";
import { identidadeDaConta } from "./acesso.shared";
import { cadastrosDoCliente, type CadastroCliente } from "./vinculo-cliente.shared";

/**
 * Corpo de sincronizarDepositosCliente (depositos.functions.ts): vincula a conta, só como
 * CLIENTE, às lojas onde ela tem cadastro, e devolve os ids das lojas. A identidade da conta é
 * lida por identidadeDaConta, a mesma regra de atualizar_meu_cadastro e contaConfereComCadastro:
 * CPF do perfil ou, sem ele, o do e-mail de login; sem CPF, o celular do login.
 * - liga à conta (portal_usuario_id) só o cadastro que bate direto com essa identidade;
 * - o achado só pelo celular de outro cadastro (segundo salto) entra apenas na lista de lojas
 *   (usuario_depositos), sem nível (R15);
 * - cadastros de outra conta, ou com outro CPF, não são tomados.
 */
export async function sincronizarLojasDaConta(admin: any, userId: string, conta: { email?: string | null; cpf?: string | null }): Promise<{ depositos: string[] }> {
  const { cpf, celular } = identidadeDaConta(conta);
  const CAMPOS = "id, deposito_id, cpf, telefone, whatsapp, portal_usuario_id";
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

  // Um mesmo cliente pode usar celulares diferentes em estabelecimentos diferentes:
  // reunimos os números dos cadastros dele e procuramos os demais estabelecimentos.
  const celulares = new Set<string>();
  for (const r of porCpf) {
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

  const { ligar: livres, lojas: lista } = cadastrosDoCliente([...cadastros.values()],
    { userId, cpf: cpf || null, celularLogin });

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
