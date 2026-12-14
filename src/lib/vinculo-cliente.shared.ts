/** Cadastro de cliente como sincronizarDepositosCliente o lê (qualquer loja). */
export type CadastroCliente = {
  id: string;
  deposito_id: string;
  cpf: string | null;
  telefone: string | null;
  whatsapp: string | null;
  portal_usuario_id: string | null;
};

const digitos = (v: string | null | undefined) => String(v ?? "").replace(/\D/g, "");

/**
 * Decide, entre os cadastros achados pelo CPF/celular da conta e pelos celulares desses
 * cadastros (segundo salto), o que a sincronização faz:
 * - ligar (portal_usuario_id = conta, o que dá nível cliente): só cadastros livres que batem
 *   DIRETO com a identidade da conta: o CPF do perfil, ou, para conta por celular, o
 *   celular do login (tel<celular>@...). Achado só pelo segundo salto nunca é ligado (R15);
 * - lojas (usuario_depositos, só a lista de lojas): as dos cadastros já da conta, dos ligados
 *   agora e dos achados pelo segundo salto.
 * Nunca toma cadastro de outra conta nem com outro CPF.
 */
export function cadastrosDoCliente(
  cadastros: CadastroCliente[],
  conta: { userId: string; cpf: string | null; celularLogin: string | null },
): { ligar: string[]; lojas: string[] } {
  const cpfConta = digitos(conta.cpf);
  const celularLogin = digitos(conta.celularLogin);
  const ligar: string[] = [];
  const lojas = new Set<string>();
  for (const r of cadastros) {
    if (r.portal_usuario_id) {
      if (r.portal_usuario_id === conta.userId) lojas.add(r.deposito_id);
      continue;
    }
    const cpfCadastro = digitos(r.cpf);
    if (cpfCadastro && cpfCadastro !== cpfConta) continue;
    const porCpf = !!cpfConta && cpfCadastro === cpfConta;
    const porLogin = !!celularLogin && (digitos(r.telefone) === celularLogin || digitos(r.whatsapp) === celularLogin);
    if (porCpf || porLogin) ligar.push(r.id);
    lojas.add(r.deposito_id);
  }
  return { ligar, lojas: [...lojas] };
}
