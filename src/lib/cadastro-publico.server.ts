import { exigirLimiteDaBusca } from './limite-consulta.server';

/**
 * Cadastro público (cadastrarClientePublico): antes de criar a conta, confere se a pessoa já
 * tem cadastro nesta loja. É uma busca pública por celular e por CPF (I3), então:
 * - conta no mesmo limite das outras buscas: 10/min por IP e 5/min por celular (ou pelo CPF,
 *   quando não há celular), antes de qualquer consulta;
 * - telefone e CPF já cadastrados dão a MESMA mensagem, que não diz qual dos dois existe.
 */
export const MSG_CADASTRO_EXISTENTE = 'Este telefone ou CPF já está cadastrado neste estabelecimento. Utilize o cadastro existente.';

export async function conferirCadastroPublicoNovo(admin: any, headers: Headers | undefined, dados: {
  depositoId: string; cpf: string; telefone: string; celular: string;
}): Promise<void> {
  await exigirLimiteDaBusca(admin, headers, dados.celular || dados.cpf, 'cadastro');
  if (dados.telefone.length >= 10) {
    const { data: existe, error } = await admin.rpc('cliente_telefone_cadastrado', { _deposito: dados.depositoId, _telefone: dados.telefone });
    if (error) throw new Error('Não foi possível verificar o telefone. Tente novamente.');
    if (existe) throw new Error(MSG_CADASTRO_EXISTENTE);
  }
  if (dados.cpf) {
    const { data: existente, error } = await admin.from('clientes').select('id')
      .eq('cpf', dados.cpf).eq('deposito_id', dados.depositoId).maybeSingle();
    if (error) throw new Error('Não foi possível concluir o cadastro. Tente novamente.');
    if (existente) throw new Error(MSG_CADASTRO_EXISTENTE);
  }
}
