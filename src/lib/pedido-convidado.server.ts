import { MSG_SEM_PERMISSAO, primeiroNome, resumirEndereco } from './acesso.shared';

/**
 * Pedido pelo link (sem login): o cliente é achado só pelo celular na loja do link. O
 * navegador recebe o primeiro nome e os endereços resumidos, cada um com um identificador
 * opaco; o endereço completo só é lido aqui, quando o pedido é enviado.
 */

export const ID_ENDERECO_PRINCIPAL = 'principal';

const CAMPOS_ENDERECO = ['cep', 'logradouro', 'numero', 'complemento', 'bairro', 'cidade', 'uf', 'ponto_referencia'] as const;
export type EnderecoCompleto = Record<(typeof CAMPOS_ENDERECO)[number], string | null>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function enderecoDe(row: any): EnderecoCompleto {
  return Object.fromEntries(CAMPOS_ENDERECO.map((c) => [c, row?.[c] ?? null])) as EnderecoCompleto;
}

/**
 * O cadastro ativo da loja com esse celular: o que tem o celular como telefone (único na loja)
 * vem antes do que só tem como whatsapp; entre iguais, o mais antigo.
 */
export async function clienteDoCelular(admin: any, depositoId: string, celular: string): Promise<any | null> {
  const { data, error } = await admin
    .from('clientes')
    .select('id, nome, telefone, whatsapp, cep, logradouro, numero, complemento, bairro, cidade, uf, ponto_referencia, pode_pedir_app, created_at')
    .eq('deposito_id', depositoId)
    .eq('ativo', true)
    .or(`telefone.eq.${celular},whatsapp.eq.${celular}`)
    .order('created_at');
  if (error) throw new Error('Não foi possível verificar seu cadastro. Tente novamente.');
  const linhas = [...((data ?? []) as any[])];
  linhas.sort((a, b) => Number(b.telefone === celular) - Number(a.telefone === celular)
    || String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')));
  return linhas[0] ?? null;
}

/** Primeiro nome e endereços resumidos ("rua · bairro") do cliente do celular. */
export async function identificacaoDoCelular(admin: any, depositoId: string, celular: string): Promise<
  { encontrado: false } | { encontrado: true; nome: string; enderecos: Array<{ id: string; resumo: string }> }> {
  const cliente = await clienteDoCelular(admin, depositoId, celular);
  if (!cliente) return { encontrado: false };
  const { data: extras, error } = await admin
    .from('cliente_enderecos')
    .select('id, logradouro, bairro, created_at')
    .eq('cliente_id', cliente.id)
    .eq('deposito_id', depositoId)
    .order('created_at', { ascending: false });
  if (error) throw new Error('Não foi possível verificar seu cadastro. Tente novamente.');
  const enderecos: Array<{ id: string; resumo: string }> = [];
  if (cliente.logradouro) enderecos.push({ id: ID_ENDERECO_PRINCIPAL, resumo: resumirEndereco(cliente) });
  for (const e of (extras ?? []) as any[]) {
    if (e.logradouro) enderecos.push({ id: String(e.id), resumo: resumirEndereco(e) });
  }
  return { encontrado: true, nome: primeiroNome(cliente.nome ?? ''), enderecos };
}

/**
 * Completa o endereço salvo escolhido no navegador: o principal do cadastro ou um de
 * cliente_enderecos que seja DESTE cliente nesta loja. Qualquer outro: permissão negada.
 */
export async function enderecoSalvoDoCliente(admin: any, depositoId: string, cliente: any, enderecoId: string): Promise<EnderecoCompleto> {
  if (enderecoId === ID_ENDERECO_PRINCIPAL) {
    if (!cliente?.logradouro || (cliente.deposito_id && cliente.deposito_id !== depositoId)) throw new Error(MSG_SEM_PERMISSAO);
    return enderecoDe(cliente);
  }
  if (!UUID.test(enderecoId)) throw new Error(MSG_SEM_PERMISSAO);
  const { data, error } = await admin
    .from('cliente_enderecos')
    .select('id, cliente_id, deposito_id, cep, logradouro, numero, complemento, bairro, cidade, uf, ponto_referencia')
    .eq('id', enderecoId)
    .eq('cliente_id', cliente.id)
    .eq('deposito_id', depositoId)
    .maybeSingle();
  if (error) throw new Error('Não foi possível conferir o endereço. Tente novamente.');
  if (!data) throw new Error(MSG_SEM_PERMISSAO);
  return enderecoDe(data);
}
