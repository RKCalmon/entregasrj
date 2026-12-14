import { describe, expect, test } from 'bun:test';
import { MSG_SEM_PERMISSAO, contaConfereComCadastro, ehNivelDeEquipe, primeiroNome, resumirEndereco, excluiContaDeAcesso, nivelAtende, podeAtribuirCargo, podeExcluirCadastro, podeResetarSenha } from '../src/lib/acesso.shared';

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
