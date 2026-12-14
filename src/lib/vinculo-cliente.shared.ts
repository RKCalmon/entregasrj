/** Cadastro de cliente como sincronizarDepositosCliente o lê (qualquer loja). */
export type CadastroCliente = {
  id: string;
  deposito_id: string;
  cpf: string | null;
  telefone: string | null;
  whatsapp: string | null;
  portal_usuario_id: string | null;
  /** D3: cadastro desativado (cliente "excluído" com histórico) não é ligado de novo. */
  ativo?: boolean | null;
};

const digitos = (v: string | null | undefined) => String(v ?? "").replace(/\D/g, "");

/**
 * Decide, entre os cadastros achados pelo CPF/celular da conta e pelos celulares desses
 * cadastros (segundo salto), o que a sincronização faz:
 * - ligar (portal_usuario_id = conta, o que dá nível cliente): só cadastros livres que batem
 *   DIRETO com a identidade da conta. Achado só pelo segundo salto nunca é ligado (R15):
 *   - pelo CPF (D1): CPF sozinho não prova quem é a pessoa. O cadastro com o CPF da conta só
 *     é ligado se o telefone ou o whatsapp dele também é um celular da conta (telefones, só
 *     dígitos), ou se ele não tem celular nenhum (cadastro da equipe sem telefone). Com outro
 *     celular, ele vai para `recusados`: não é ligado nem listado (pode ser de um estranho
 *     que usou o CPF de outra pessoa);
 *   - pelo login: conta por celular, cadastro com o celular do login (tel<celular>@...);
 * - lojas (usuario_depositos, só a lista de lojas): as dos cadastros já da conta, dos ligados
 *   agora e dos achados pelo segundo salto.
 * Nunca toma cadastro de outra conta nem com outro CPF, nem cadastro inativo sem vínculo (D3:
 * cliente desativado em vez de apagado), que também vai para `recusados`.
 */
export function cadastrosDoCliente(
  cadastros: CadastroCliente[],
  conta: { userId: string; cpf: string | null; celularLogin: string | null; telefones?: string[] },
): { ligar: string[]; lojas: string[]; recusados: string[] } {
  const cpfConta = digitos(conta.cpf);
  const celularLogin = digitos(conta.celularLogin);
  const telefonesConta = new Set([celularLogin, ...(conta.telefones ?? []).map(digitos)].filter(Boolean));
  const ligar: string[] = [];
  const recusados: string[] = [];
  const lojas = new Set<string>();
  for (const r of cadastros) {
    if (r.portal_usuario_id) {
      if (r.portal_usuario_id === conta.userId) lojas.add(r.deposito_id);
      continue;
    }
    // D3: cadastro inativo e sem vínculo (a equipe o "excluiu", mas ele tinha histórico).
    if (r.ativo === false) { recusados.push(r.id); continue; }
    const cpfCadastro = digitos(r.cpf);
    if (cpfCadastro && cpfCadastro !== cpfConta) continue;
    const celulares = [digitos(r.telefone), digitos(r.whatsapp)].filter(Boolean);
    const porCpf = !!cpfConta && cpfCadastro === cpfConta;
    if (porCpf && celulares.length && !celulares.some((c) => telefonesConta.has(c))) {
      recusados.push(r.id);
      continue;
    }
    const porLogin = !!celularLogin && celulares.includes(celularLogin);
    if (porCpf || porLogin) ligar.push(r.id);
    lojas.add(r.deposito_id);
  }
  return { ligar, lojas: [...lojas], recusados };
}
