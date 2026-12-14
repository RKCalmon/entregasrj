import { describe, expect, test } from 'bun:test';
import { MSG_SEM_PERMISSAO, ROTULO_NIVEL, destinoAposEscolherLoja, precisaEscolherLoja, chaveDaRota, contaConfereComCadastro, podeAdicionarCelular, telefonesDoUsuarioAuth, mesclarTelefones, ehNivelDeEquipe, itensDeMenuPermitidos, niveisDeCargoOferecidos, primeiroNome, resumirEndereco, excluiContaDeAcesso, nivelAtende, podeAtribuirCargo, podeExcluirCadastro, podeResetarSenha, rotaPermitida, rotuloOperador } from '../src/lib/acesso.shared';
import { MSG_FALHA_CONFERIR_CADASTRO, MSG_SEM_CADASTRO_NA_LOJA, bloqueioDoPedido, cadastroParaMeusDados, mensagemDoSolicitante } from '../src/lib/pedido.shared';

describe('nivelAtende', () => {
  test('equipe não atende o exigido gerente', () => {
    expect(nivelAtende('equipe', 'gerente', false)).toBe(false);
  });
  test('Master atende mesmo sem nível na loja', () => {
    expect(nivelAtende(null, 'equipe', true)).toBe(true);
  });
  test('admin e gerente atendem gerente; equipe atende equipe', () => {
    expect(nivelAtende('admin', 'gerente', false)).toBe(true);
    expect(nivelAtende('gerente', 'gerente', false)).toBe(true);
    expect(nivelAtende('equipe', 'equipe', false)).toBe(true);
    expect(nivelAtende('gerente', 'equipe', false)).toBe(true);
  });
  test('entregador, cliente e sem nível não atendem equipe', () => {
    expect(nivelAtende('entregador', 'equipe', false)).toBe(false);
    expect(nivelAtende('cliente', 'equipe', false)).toBe(false);
    expect(nivelAtende(null, 'equipe', false)).toBe(false);
  });
});

describe('podeResetarSenha', () => {
  test('gerente não reseta admin', () => {
    expect(podeResetarSenha({ nivel: 'gerente', master: false }, { nivel: 'admin', master: false, mesmaLoja: true })).toBe(false);
  });
  test('gerente não reseta equipe de outra loja', () => {
    expect(podeResetarSenha({ nivel: 'gerente', master: false }, { nivel: 'equipe', master: false, mesmaLoja: false })).toBe(false);
  });
  test('admin reseta cliente da própria loja', () => {
    expect(podeResetarSenha({ nivel: 'admin', master: false }, { nivel: 'cliente', master: false, mesmaLoja: true })).toBe(true);
  });
  test('admin não reseta o Master', () => {
    expect(podeResetarSenha({ nivel: 'admin', master: false }, { nivel: null, master: true, mesmaLoja: true })).toBe(false);
  });
  test('Master reseta o Master', () => {
    expect(podeResetarSenha({ nivel: null, master: true }, { nivel: null, master: true, mesmaLoja: false })).toBe(true);
  });
  test('R18: Master passa antes da conferência de mesma loja', () => {
    expect(podeResetarSenha({ nivel: null, master: true }, { nivel: 'equipe', master: false, mesmaLoja: false })).toBe(true);
    expect(podeExcluirCadastro({ nivel: null, master: true }, { nivel: 'cliente', master: false, mesmaLoja: false, ligadoEmOutraLoja: false })).toBe(true);
  });
  test('equipe não reseta ninguém', () => {
    expect(podeResetarSenha({ nivel: 'equipe', master: false }, { nivel: 'cliente', master: false, mesmaLoja: true })).toBe(false);
  });
  test('gerente reseta gerente, equipe, entregador e cliente da própria loja', () => {
    for (const nivel of ['gerente', 'equipe', 'entregador', 'cliente'] as const) {
      expect(podeResetarSenha({ nivel: 'gerente', master: false }, { nivel, master: false, mesmaLoja: true })).toBe(true);
    }
  });
  test('gerente não alcança conta ligada a outra loja (R11/R14)', () => {
    expect(podeResetarSenha({ nivel: 'gerente', master: false }, { nivel: 'equipe', master: false, mesmaLoja: true, ligadoEmOutraLoja: true })).toBe(false);
    expect(podeResetarSenha({ nivel: 'admin', master: false }, { nivel: 'equipe', master: false, mesmaLoja: true, ligadoEmOutraLoja: true })).toBe(false);
  });
  test('gerente não alcança cliente que também existe em outra loja (R14)', () => {
    expect(podeResetarSenha({ nivel: 'gerente', master: false }, { nivel: 'cliente', master: false, mesmaLoja: true, ligadoEmOutraLoja: true })).toBe(false);
  });
  test('Master alcança conta ligada a outra loja (R14)', () => {
    expect(podeResetarSenha({ nivel: 'admin', master: true }, { nivel: 'cliente', master: false, mesmaLoja: true, ligadoEmOutraLoja: true })).toBe(true);
  });
  test('gerente alcança cliente só desta loja (R14)', () => {
    expect(podeResetarSenha({ nivel: 'gerente', master: false }, { nivel: 'cliente', master: false, mesmaLoja: true, ligadoEmOutraLoja: false })).toBe(true);
  });
});

describe('podeAtribuirCargo', () => {
  test('gerente não promove a admin', () => {
    expect(podeAtribuirCargo({ nivel: 'gerente', master: false }, 'equipe', 'admin')).toBe(false);
    expect(podeAtribuirCargo({ nivel: 'gerente', master: false }, null, 'admin')).toBe(false);
  });
  test('gerente não rebaixa nem desliga admin', () => {
    expect(podeAtribuirCargo({ nivel: 'gerente', master: false }, 'admin', 'gerente')).toBe(false);
    expect(podeAtribuirCargo({ nivel: 'gerente', master: false }, 'admin', null)).toBe(false);
  });
  test('admin e Master mexem em admin', () => {
    expect(podeAtribuirCargo({ nivel: 'admin', master: false }, 'admin', 'admin')).toBe(true);
    expect(podeAtribuirCargo({ nivel: 'admin', master: false }, 'equipe', 'admin')).toBe(true);
    expect(podeAtribuirCargo({ nivel: null, master: true }, 'admin', 'equipe')).toBe(true);
  });
  test('gerente troca entre cargos que não são admin', () => {
    expect(podeAtribuirCargo({ nivel: 'gerente', master: false }, 'equipe', 'equipe')).toBe(true);
    expect(podeAtribuirCargo({ nivel: 'gerente', master: false }, 'entregador', 'gerente')).toBe(true);
    expect(podeAtribuirCargo({ nivel: 'gerente', master: false }, null, 'equipe')).toBe(true);
  });
});

describe('podeExcluirCadastro e excluiContaDeAcesso (R16)', () => {
  const gerente = { nivel: 'gerente' as const, master: false };
  test('gerente exclui cadastro de cliente cuja conta é ligada a outra loja (só desvincula)', () => {
    expect(podeExcluirCadastro(gerente, { nivel: 'cliente', master: false, mesmaLoja: true, ligadoEmOutraLoja: true })).toBe(true);
  });
  test('desvincular mantém a conta de acesso, mesmo sem vínculo restante visto na hora', () => {
    expect(excluiContaDeAcesso(true, false)).toBe(false);
    expect(excluiContaDeAcesso(true, true)).toBe(false);
  });
  test('conta só desta loja: exclui a conta quando não resta vínculo', () => {
    expect(excluiContaDeAcesso(false, false)).toBe(true);
    expect(excluiContaDeAcesso(false, true)).toBe(false);
  });
  test('conta só desta loja segue a regra do reset (gerente não alcança admin nem Master)', () => {
    expect(podeExcluirCadastro(gerente, { nivel: 'cliente', master: false, mesmaLoja: true, ligadoEmOutraLoja: false })).toBe(true);
    expect(podeExcluirCadastro(gerente, { nivel: 'admin', master: false, mesmaLoja: true, ligadoEmOutraLoja: false })).toBe(false);
    expect(podeExcluirCadastro(gerente, { nivel: null, master: true, mesmaLoja: true, ligadoEmOutraLoja: false })).toBe(false);
  });
  test('conta do Master: só o Master exclui ou desvincula', () => {
    expect(podeExcluirCadastro(gerente, { nivel: 'cliente', master: true, mesmaLoja: true, ligadoEmOutraLoja: true })).toBe(false);
    expect(podeExcluirCadastro({ nivel: 'admin', master: false }, { nivel: 'cliente', master: true, mesmaLoja: true, ligadoEmOutraLoja: true })).toBe(false);
    expect(podeExcluirCadastro({ nivel: 'admin', master: true }, { nivel: 'cliente', master: true, mesmaLoja: true, ligadoEmOutraLoja: true })).toBe(true);
  });
  test('equipe não exclui nem desvincula', () => {
    expect(podeExcluirCadastro({ nivel: 'equipe', master: false }, { nivel: 'cliente', master: false, mesmaLoja: true, ligadoEmOutraLoja: true })).toBe(false);
  });
});

test('níveis de equipe', () => {
  expect(['admin', 'gerente', 'equipe', 'entregador'].every((n) => ehNivelDeEquipe(n as any))).toBe(true);
  expect(ehNivelDeEquipe('cliente')).toBe(false);
  expect(ehNivelDeEquipe(null)).toBe(false);
});

test('mensagem de permissão negada', () => {
  expect(MSG_SEM_PERMISSAO).toBe('Você não tem permissão para isso.');
});

describe('contaConfereComCadastro (0c)', () => {
  test('CPF do cadastro confere com o CPF do perfil ou do login, só pelos dígitos', () => {
    expect(contaConfereComCadastro({ email: 'tel21988875052@gestao.local', cpf: '16383586807' }, { cpf: '163.835.868-07' })).toBe(true);
    expect(contaConfereComCadastro({ email: '16383586807@gestao.local', cpf: null }, { cpf: '16383586807' })).toBe(true);
    expect(contaConfereComCadastro({ email: '16383586807@gestao.local', cpf: '22222222222' }, { cpf: '16383586807' })).toBe(false);
  });
  test('cadastro sem CPF: só conta sem CPF cujo celular de login é o telefone ou whatsapp', () => {
    expect(contaConfereComCadastro({ email: 'tel21988875052@gestao.local', cpf: null }, { telefone: '(21) 98887-5052' })).toBe(true);
    expect(contaConfereComCadastro({ email: 'tel21988875052@gestao.local', cpf: null }, { whatsapp: '21988875052' })).toBe(true);
    expect(contaConfereComCadastro({ email: 'tel21988875052@gestao.local', cpf: '16383586807' }, { telefone: '21988875052' })).toBe(false);
    expect(contaConfereComCadastro({ email: 'x@teste.local', cpf: null }, { telefone: '21988875052' })).toBe(false);
  });
  test('D1: cadastro com CPF e celular só confere se o celular é da conta (login ou app_metadata.telefones)', () => {
    const cadastro = { cpf: '16383586807', telefone: '(21) 98887-5052', whatsapp: null };
    expect(contaConfereComCadastro({ email: '16383586807@gestao.local', cpf: null }, cadastro)).toBe(false);
    expect(contaConfereComCadastro({ email: '16383586807@gestao.local', cpf: null, telefones: ['21900000000'] }, cadastro)).toBe(false);
    expect(contaConfereComCadastro({ email: '16383586807@gestao.local', cpf: null, telefones: ['21988875052'] }, cadastro)).toBe(true);
    expect(contaConfereComCadastro({ email: 'tel21988875052@gestao.local', cpf: '16383586807' }, cadastro)).toBe(true);
    expect(contaConfereComCadastro({ email: '16383586807@gestao.local', cpf: null }, { cpf: '16383586807', telefone: '', whatsapp: null })).toBe(true);
  });
});

describe('telefonesDoUsuarioAuth (D1, só dados do servidor)', () => {
  test('celular do login e app_metadata.telefones, só dígitos com DDD; user_metadata nunca conta', () => {
    expect(telefonesDoUsuarioAuth({ email: 'tel21988875052@gestao.local', app_metadata: { telefones: ['(21) 97777-0000', '123'] }, user_metadata: { telefone: '21911112222' } }))
      .toEqual(['21988875052', '21977770000']);
    expect(telefonesDoUsuarioAuth({ email: '16383586807@gestao.local', app_metadata: { telefones: 'x' } })).toEqual([]);
    expect(telefonesDoUsuarioAuth(null)).toEqual([]);
  });
  test('mesclarTelefones junta sem repetir e ignora números curtos', () => {
    expect(mesclarTelefones(['21988875052'], ['(21) 98887-5052', '21977770000', '99'])).toEqual(['21988875052', '21977770000']);
  });
});

describe('dados públicos resumidos (Task 7)', () => {
  test('primeiroNome', () => {
    expect(primeiroNome('Déborah Calmon')).toBe('Déborah');
    expect(primeiroNome('  Ana  ')).toBe('Ana');
    expect(primeiroNome('')).toBe('');
  });
  test('resumirEndereco: rua e bairro, sem número nem complemento', () => {
    expect(resumirEndereco({ logradouro: 'Rua A, 12', bairro: 'Centro' })).toBe('Rua A · Centro');
    expect(resumirEndereco({ logradouro: 'Rua A', bairro: 'Centro' })).toBe('Rua A · Centro');
    expect(resumirEndereco({ logradouro: 'Av. Brasil, 1500 apto 302', bairro: 'Vila Nova' })).toBe('Av. Brasil · Vila Nova');
    expect(resumirEndereco({ logradouro: 'Rua das Flores nº 45', bairro: null })).toBe('Rua das Flores');
    expect(resumirEndereco({ logradouro: null, bairro: 'Centro' })).toBe('Centro');
    expect(resumirEndereco({ logradouro: 'Rua 7 de Setembro', bairro: 'Centro' })).toBe('Rua 7 de Setembro · Centro');
  });
});

describe('menu e rotas por nível (Task 9)', () => {
  test('equipe não vê gestão, mas vê relatórios, caixa e PDV', () => {
    const itens = itensDeMenuPermitidos('equipe', false);
    for (const chave of ['equipe', 'cargos', 'configuracoes', 'pagamentos', 'auditoria']) expect(itens.has(chave)).toBe(false);
    for (const chave of ['relatorios', 'caixa', 'pdv']) expect(itens.has(chave)).toBe(true);
  });
  test('gerente e admin veem contas a pagar e o resto da gestão', () => {
    expect(itensDeMenuPermitidos('gerente', false).has('pagamentos')).toBe(true);
    for (const chave of ['equipe', 'cargos', 'configuracoes', 'auditoria', 'painel']) {
      expect(itensDeMenuPermitidos('admin', false).has(chave)).toBe(true);
    }
  });
  test('Master vê tudo mesmo sem nível na loja', () => {
    expect(itensDeMenuPermitidos(null, true).has('auditoria')).toBe(true);
    expect(itensDeMenuPermitidos(null, true).has('caixa')).toBe(true);
  });
  test('entregador, cliente e sem nível não veem o menu da equipe', () => {
    for (const nivel of ['entregador', 'cliente', null] as const) expect(itensDeMenuPermitidos(nivel, false).size).toBe(0);
  });
  test('chaveDaRota: painel, primeira parte do caminho, ou nulo fora do menu', () => {
    expect(chaveDaRota('/')).toBe('painel');
    expect(chaveDaRota('/caixa')).toBe('caixa');
    expect(chaveDaRota('/pagamentos/x')).toBe('pagamentos');
    expect(chaveDaRota('/portal/pedido')).toBeNull();
    expect(chaveDaRota('/trocar-senha')).toBeNull();
  });
  test('rotaPermitida: gestão só para gerente; caminhos fora do menu passam', () => {
    expect(rotaPermitida('/cargos', 'equipe', false)).toBe(false);
    expect(rotaPermitida('/auditoria', 'equipe', false)).toBe(false);
    expect(rotaPermitida('/caixa', 'equipe', false)).toBe(true);
    expect(rotaPermitida('/', 'equipe', false)).toBe(true);
    expect(rotaPermitida('/cargos', 'gerente', false)).toBe(true);
    expect(rotaPermitida('/selecionar-deposito', 'equipe', false)).toBe(true);
    expect(rotaPermitida('/pagamentos', null, true)).toBe(true);
  });
});

describe('menu da equipe: Equipe e Minhas entregas (minor da revisão final, spec §8)', () => {
  test('"Minhas entregas" só para quem é entregador (em qualquer loja); caixa não é entregador', () => {
    expect(itensDeMenuPermitidos('equipe', false).has('minhas-entregas')).toBe(false);
    expect(itensDeMenuPermitidos('gerente', false).has('minhas-entregas')).toBe(false);
    expect(itensDeMenuPermitidos(null, true).has('minhas-entregas')).toBe(false);
    expect(itensDeMenuPermitidos('equipe', false, true).has('minhas-entregas')).toBe(true);
    expect(itensDeMenuPermitidos('admin', false, true).has('minhas-entregas')).toBe(true);
    expect(rotaPermitida('/minhas-entregas', 'equipe', false)).toBe(false);
    expect(rotaPermitida('/minhas-entregas', 'equipe', false, true)).toBe(true);
    // Ser entregador não abre o menu da equipe para quem não é da equipe na loja ativa.
    expect(itensDeMenuPermitidos('entregador', false, true).size).toBe(0);
  });
  test('"Equipe" (tela e card do painel) só para gerente, admin ou Master', () => {
    expect(itensDeMenuPermitidos('equipe', false).has('equipe')).toBe(false);
    expect(itensDeMenuPermitidos('equipe', false, true).has('equipe')).toBe(false);
    expect(itensDeMenuPermitidos('gerente', false).has('equipe')).toBe(true);
    expect(itensDeMenuPermitidos(null, true).has('equipe')).toBe(true);
  });
});

describe('nível de acesso na tela Cargos (Task 9)', () => {
  test('gerente não oferece Admin (o gatilho R13 recusaria)', () => {
    expect(niveisDeCargoOferecidos('gerente', false)).toEqual(['gerente', 'equipe', 'entregador']);
  });
  test('admin e Master oferecem Admin', () => {
    expect(niveisDeCargoOferecidos('admin', false)).toEqual(['admin', 'gerente', 'equipe', 'entregador']);
    expect(niveisDeCargoOferecidos(null, true)).toEqual(['admin', 'gerente', 'equipe', 'entregador']);
  });
  test('rótulos do nível', () => {
    expect(ROTULO_NIVEL.admin).toBe('Admin');
    expect(ROTULO_NIVEL.entregador).toBe('Entregador');
  });
});

describe('operador do caixa (Task 9)', () => {
  test('nome quando visível; senão Master ou Ex-funcionário', () => {
    expect(rotuloOperador('Ana Souza', false)).toBe('Ana Souza');
    expect(rotuloOperador('  ', true)).toBe('Master');
    expect(rotuloOperador(null, true)).toBe('Master');
    expect(rotuloOperador(undefined, false)).toBe('Ex-funcionário');
  });
});

describe('Meus dados e o pedido usam o mesmo cadastro (Task 9)', () => {
  const cli = (id: string, ativo = true, pode_pedir_app = true) => ({ id, ativo, pode_pedir_app });
  test('cliente ligado, ativo e com app vence o funcionário (como o pedido)', () => {
    expect(cadastroParaMeusDados([cli('a', true, false), cli('b')], { id: 'f' })).toEqual({ tipo: 'cliente', cliente: cli('b') });
  });
  test('sem cliente que pode pedir, o funcionário ativo (como o pedido)', () => {
    expect(cadastroParaMeusDados([cli('a', true, false)], { id: 'f' })).toEqual({ tipo: 'funcionario', funcionario: { id: 'f' } });
  });
  test('sem funcionário, mostra o próprio cadastro de cliente mesmo sem app ou inativo', () => {
    expect(cadastroParaMeusDados([cli('i', false), cli('a', true, false)], null)).toEqual({ tipo: 'cliente', cliente: cli('a', true, false) });
    expect(cadastroParaMeusDados([cli('i', false)], null)).toEqual({ tipo: 'cliente', cliente: cli('i', false) });
  });
  test('nada ligado: nulo', () => {
    expect(cadastroParaMeusDados([], null)).toBeNull();
  });
  test('tela do pedido: sem cadastro na loja vira a mensagem própria', () => {
    expect(mensagemDoSolicitante(MSG_SEM_PERMISSAO)).toBe(MSG_SEM_CADASTRO_NA_LOJA);
    expect(MSG_SEM_CADASTRO_NA_LOJA).toBe('Você ainda não tem cadastro nesta loja.');
    expect(mensagemDoSolicitante('Seu cadastro nesta loja está inativo. Fale com a loja.')).toBe('Seu cadastro nesta loja está inativo. Fale com a loja.');
  });
  test('tela do pedido: falha na sincronização ou na consulta é falha (com nova tentativa), nunca "sem cadastro"', () => {
    const recusa = { ok: false as const, mensagem: MSG_SEM_PERMISSAO };
    expect(bloqueioDoPedido({ sincronizacaoFalhou: true, solicitanteFalhou: false, solicitante: undefined }))
      .toEqual({ tipo: 'falha', mensagem: MSG_FALHA_CONFERIR_CADASTRO });
    expect(bloqueioDoPedido({ sincronizacaoFalhou: true, solicitanteFalhou: false, solicitante: recusa }))
      .toEqual({ tipo: 'falha', mensagem: MSG_FALHA_CONFERIR_CADASTRO });
    expect(bloqueioDoPedido({ sincronizacaoFalhou: false, solicitanteFalhou: true, solicitante: undefined }))
      .toEqual({ tipo: 'falha', mensagem: MSG_FALHA_CONFERIR_CADASTRO });
    expect(bloqueioDoPedido({ sincronizacaoFalhou: false, solicitanteFalhou: false, solicitante: recusa }))
      .toEqual({ tipo: 'recusa', mensagem: MSG_SEM_CADASTRO_NA_LOJA });
    expect(bloqueioDoPedido({ sincronizacaoFalhou: false, solicitanteFalhou: false, solicitante: undefined })).toBeNull();
    expect(MSG_FALHA_CONFERIR_CADASTRO).not.toBe(MSG_SEM_CADASTRO_NA_LOJA);
  });
});

describe('escolha de loja com R33 (entregador em qualquer loja)', () => {
  test('destino: equipe da loja escolhida vai ao painel, mesmo sendo entregador em outra', () => {
    expect(destinoAposEscolherLoja({ nivelNaLoja: 'gerente', master: false, entregador: true })).toBe('/');
    expect(destinoAposEscolherLoja({ nivelNaLoja: 'equipe', master: false, entregador: true })).toBe('/');
    expect(destinoAposEscolherLoja({ nivelNaLoja: 'cliente', master: true, entregador: true })).toBe('/');
  });
  test('destino: entregador que não é equipe na loja escolhida vai fazer o pedido', () => {
    expect(destinoAposEscolherLoja({ nivelNaLoja: 'entregador', master: false, entregador: true })).toBe('/portal/pedido');
    expect(destinoAposEscolherLoja({ nivelNaLoja: 'cliente', master: false, entregador: true })).toBe('/portal/pedido');
    expect(destinoAposEscolherLoja({ nivelNaLoja: null, master: false, entregador: true })).toBe('/portal/pedido');
  });
  test('destino: cliente e nível desconhecido vão a "/" (o layout leva ao app)', () => {
    expect(destinoAposEscolherLoja({ nivelNaLoja: 'cliente', master: false, entregador: false })).toBe('/');
    expect(destinoAposEscolherLoja({ nivelNaLoja: undefined, master: false, entregador: true })).toBe('/');
  });
  test('precisa escolher: equipe em alguma das lojas escolhe, mesmo sendo entregador', () => {
    const base = { quantidade: 2, temAtual: false, entregador: true, master: false };
    expect(precisaEscolherLoja({ ...base, niveis: ['gerente', 'entregador'] })).toBe(true);
    expect(precisaEscolherLoja({ ...base, niveis: ['entregador', 'cliente'] })).toBe(false);
    // Nível desconhecido (consulta falhou): escolher é o caminho seguro.
    expect(precisaEscolherLoja({ ...base, niveis: ['entregador', undefined] })).toBe(true);
    expect(precisaEscolherLoja({ ...base, master: true, niveis: ['entregador', 'cliente'] })).toBe(true);
  });
  test('precisa escolher: só com mais de uma loja e nenhuma atual', () => {
    expect(precisaEscolherLoja({ quantidade: 2, temAtual: false, entregador: false, master: false, niveis: ['cliente', 'cliente'] })).toBe(true);
    expect(precisaEscolherLoja({ quantidade: 1, temAtual: false, entregador: false, master: false, niveis: ['gerente'] })).toBe(false);
    expect(precisaEscolherLoja({ quantidade: 2, temAtual: true, entregador: false, master: false, niveis: ['gerente', 'equipe'] })).toBe(false);
  });
});

describe('podeAdicionarCelular (pessoa que trocou de número)', () => {
  const gerente = { nivel: 'gerente' as const, master: false };
  const admin = { nivel: 'admin' as const, master: false };
  test('conta de cliente ligada também a outras lojas: gerente e admin podem', () => {
    expect(podeAdicionarCelular(gerente, { master: false, adminEmAlgumaLoja: false })).toBe(true);
    expect(podeAdicionarCelular(admin, { master: false, adminEmAlgumaLoja: false })).toBe(true);
  });
  test('conta admin em alguma loja: só admin ou Master; conta do Master: só o Master', () => {
    expect(podeAdicionarCelular(gerente, { master: false, adminEmAlgumaLoja: true })).toBe(false);
    expect(podeAdicionarCelular(admin, { master: false, adminEmAlgumaLoja: true })).toBe(true);
    expect(podeAdicionarCelular(admin, { master: true, adminEmAlgumaLoja: true })).toBe(false);
    expect(podeAdicionarCelular({ nivel: null, master: true }, { master: true, adminEmAlgumaLoja: true })).toBe(true);
  });
  test('equipe, entregador e cliente nunca', () => {
    for (const nivel of ['equipe', 'entregador', 'cliente', null] as const) {
      expect(podeAdicionarCelular({ nivel, master: false }, { master: false, adminEmAlgumaLoja: false })).toBe(false);
    }
  });
});
