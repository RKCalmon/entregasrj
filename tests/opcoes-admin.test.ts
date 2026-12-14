import { describe, expect, test } from 'bun:test';
import {
  avisoExcluirGrupo,
  avisoPausar,
  dependentesDasOpcoes,
  dependentesDoGrupo,
  diffPrecos,
  embalagemSchema,
  gradeDosPrecos,
  grupoDaCondicao,
  grupoSchema,
  mensagemDoErro,
  opcaoSchema,
  opcoesDaCondicao,
  paraNumero,
  precoPorUnidade,
  precosPorOpcao,
  reordenar,
} from '../src/lib/opcoes-admin';
import { MSG_SEM_PERMISSAO, itensDeMenuPermitidos, rotaPermitida } from '../src/lib/acesso.shared';

const grupoBase = { nome: 'Acompanhamentos', instrucao: '', tipo: 'comum', minimo: 0, maximo: 6, permite_repetir: false, ativo: true };

describe('grupoSchema', () => {
  test('aceita um grupo comum e limpa a instrução vazia', () => {
    const r = grupoSchema.parse({ ...grupoBase, nome: '  Acompanhamentos  ' });
    expect(r.nome).toBe('Acompanhamentos');
    expect(r.instrucao).toBeNull();
  });
  test('recusa mínimo 3 e máximo 2', () => {
    const r = grupoSchema.safeParse({ ...grupoBase, minimo: 3, maximo: 2 });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0].message).toBe('O máximo não pode ser menor que o mínimo.');
  });
  test('recusa máximo 0', () => {
    expect(grupoSchema.safeParse({ ...grupoBase, minimo: 0, maximo: 0 }).success).toBe(false);
  });
  test('recusa sabores com repetir', () => {
    const r = grupoSchema.safeParse({ ...grupoBase, tipo: 'sabores', permite_repetir: true });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0].message).toBe('Sabores não podem repetir.');
  });
  test('recusa nome em branco', () => {
    expect(grupoSchema.safeParse({ ...grupoBase, nome: '   ' }).success).toBe(false);
  });
  test('aceita números vindos do campo de texto', () => {
    const r = grupoSchema.parse({ ...grupoBase, minimo: '1', maximo: '2', tipo: 'sabores' });
    expect(r).toMatchObject({ minimo: 1, maximo: 2, tipo: 'sabores' });
  });
});

describe('opcaoSchema', () => {
  test('acréscimo "7,00" vira 7 e produto vazio vira nulo', () => {
    expect(opcaoSchema.parse({ nome: 'Camarão', acrescimo: '7,00', produto_id: '', ativo: true, ordem: 0 }))
      .toEqual({ nome: 'Camarão', acrescimo: 7, produto_id: null, ativo: true, ordem: 0 });
  });
  test('recusa acréscimo negativo', () => {
    expect(opcaoSchema.safeParse({ nome: 'X', acrescimo: -1, produto_id: null, ativo: true, ordem: 0 }).success).toBe(false);
  });
});

describe('embalagemSchema', () => {
  const base = { nome: 'Engradado 24', unidades: 24, preco: '89,90', preco_loja: '', ativo: true, ordem: 0 };
  test('aceita o engradado e deixa o preço da loja nulo', () => {
    expect(embalagemSchema.parse(base)).toEqual({ nome: 'Engradado 24', unidades: 24, preco: 89.9, preco_loja: null, ativo: true, ordem: 0 });
  });
  test('recusa unidades 1 e 0', () => {
    expect(embalagemSchema.safeParse({ ...base, unidades: 1 }).success).toBe(false);
    expect(embalagemSchema.safeParse({ ...base, unidades: 0 }).success).toBe(false);
  });
  test('recusa preço zero', () => {
    expect(embalagemSchema.safeParse({ ...base, preco: '0' }).success).toBe(false);
  });
});

describe('paraNumero', () => {
  test('vírgula, ponto de milhar e vazio', () => {
    expect(paraNumero('14,90')).toBe(14.9);
    expect(paraNumero('1.234,56')).toBe(1234.56);
    expect(paraNumero('8.9')).toBe(8.9);
    expect(paraNumero(3)).toBe(3);
    expect(paraNumero('')).toBeNull();
    expect(paraNumero('abc')).toBeNaN();
  });
});

describe('precosPorOpcao', () => {
  test('ignora células vazias e converte "14,90" em 14.9', () => {
    expect(precosPorOpcao({
      borda: { pequena: '8,90', media: '', grande: '14,90' },
      cheddar: { pequena: '', media: '', grande: '' },
      calabresa: { pequena: 0, media: 3 },
    })).toEqual([
      { opcao_id: 'borda', quando_opcao_id: 'pequena', acrescimo: 8.9 },
      { opcao_id: 'borda', quando_opcao_id: 'grande', acrescimo: 14.9 },
      { opcao_id: 'calabresa', quando_opcao_id: 'pequena', acrescimo: 0 },
      { opcao_id: 'calabresa', quando_opcao_id: 'media', acrescimo: 3 },
    ]);
  });
  test('recusa célula inválida ou negativa', () => {
    expect(() => precosPorOpcao({ borda: { grande: 'abc' } })).toThrow('Acréscimo inválido: abc.');
    expect(() => precosPorOpcao({ borda: { grande: '-1' } })).toThrow('Acréscimo inválido: -1.');
  });
});

describe('gradeDosPrecos, grupoDaCondicao e diffPrecos', () => {
  const opcoes = [
    { id: 'p', grupo_id: 'tamanho' }, { id: 'g', grupo_id: 'tamanho' }, { id: 'borda', grupo_id: 'borda' },
  ];
  const existentes = [
    { opcao_id: 'borda', quando_opcao_id: 'p', acrescimo: 8.9 },
    { opcao_id: 'borda', quando_opcao_id: 'g', acrescimo: 14.9 },
  ];
  test('a grade volta com vírgula e o grupo da condição é o das colunas', () => {
    expect(gradeDosPrecos(existentes, ['borda'])).toEqual({ borda: { p: '8,90', g: '14,90' } });
    expect(grupoDaCondicao(existentes, ['borda'], opcoes)).toBe('tamanho');
    expect(grupoDaCondicao([], ['borda'], opcoes)).toBeNull();
  });
  test('apaga o que saiu da grade e grava o resto', () => {
    const r = diffPrecos(existentes, [{ opcao_id: 'borda', quando_opcao_id: 'g', acrescimo: 15 }]);
    expect(r.apagar).toEqual([{ opcao_id: 'borda', quando_opcao_id: 'p' }]);
    expect(r.gravar).toEqual([{ opcao_id: 'borda', quando_opcao_id: 'g', acrescimo: 15 }]);
  });
  test('o que não mudou não é regravado', () => {
    const r = diffPrecos(existentes, [{ opcao_id: 'borda', quando_opcao_id: 'p', acrescimo: 8.9 }]);
    expect(r).toEqual({ apagar: [{ opcao_id: 'borda', quando_opcao_id: 'g' }], gravar: [] });
  });
});

describe('reordenar', () => {
  const itens = [{ id: 'a', ordem: 0 }, { id: 'b', ordem: 1 }, { id: 'c', ordem: 5 }];
  test('sobe um item e devolve só os que mudaram de ordem', () => {
    expect(reordenar(itens, 'c', -1)).toEqual([{ id: 'c', ordem: 1 }, { id: 'b', ordem: 2 }]);
  });
  test('na ponta não muda nada', () => {
    expect(reordenar(itens, 'a', -1)).toEqual([]);
    expect(reordenar(itens, 'c', 1)).toEqual([]);
  });
  test('ordem empatada desempata pela posição', () => {
    expect(reordenar([{ id: 'a', ordem: 0 }, { id: 'b', ordem: 0 }], 'b', -1)).toEqual([{ id: 'a', ordem: 1 }]);
  });
});

describe('condição "só aparece se…"', () => {
  const grupos = [{ id: 'trio', nome: 'Transformar em trio?' }, { id: 'refri', nome: 'Sabor do refri' }, { id: 'borda', nome: 'Borda' }];
  const opcoes = [
    { id: 'sim', grupo_id: 'trio', nome: 'Sim', ordem: 0, ativo: true },
    { id: 'coca', grupo_id: 'refri', nome: 'Coca-Cola lata', ordem: 0, ativo: true },
    { id: 'catupiry', grupo_id: 'borda', nome: 'Catupiry', ordem: 0, ativo: false },
  ];
  const vinculos = [
    { produto_id: 'x', grupo_id: 'trio', ordem: 0, depende_opcao_id: null },
    { produto_id: 'x', grupo_id: 'refri', ordem: 1, depende_opcao_id: 'sim' },
  ];
  test('lista as opções dos outros grupos do produto', () => {
    expect(opcoesDaCondicao({ produtoId: 'x', grupoId: 'refri', vinculos, grupos, opcoes }))
      .toEqual([{ id: 'sim', rotulo: 'Transformar em trio?: Sim' }]);
    expect(opcoesDaCondicao({ produtoId: 'x', grupoId: 'trio', vinculos, grupos, opcoes }))
      .toEqual([{ id: 'coca', rotulo: 'Sabor do refri: Coca-Cola lata' }]);
  });
  test('desligar um grupo de que outro depende é barrado', () => {
    expect(dependentesDoGrupo({ produtoId: 'x', grupoId: 'trio', vinculos, opcoes })).toEqual(['refri']);
    expect(dependentesDoGrupo({ produtoId: 'x', grupoId: 'refri', vinculos, opcoes })).toEqual([]);
  });
});

describe('precoPorUnidade', () => {
  test('arredonda meio para cima em centavos', () => {
    expect(precoPorUnidade(89.9, 24)).toBe(3.75);
    expect(precoPorUnidade(10, 3)).toBe(3.33);
    expect(precoPorUnidade(0.05, 2)).toBe(0.03);
  });
});

describe('mensagemDoErro', () => {
  test('RLS vira a mensagem de permissão; o resto passa como veio', () => {
    expect(mensagemDoErro({ code: '42501', message: 'new row violates row-level security policy for table "opcoes"' })).toBe(MSG_SEM_PERMISSAO);
    expect(mensagemDoErro({ message: 'new row violates row-level security policy' })).toBe(MSG_SEM_PERMISSAO);
    expect(mensagemDoErro({ code: 'P0001', message: 'O produto já tem um grupo de sabores.' })).toBe('O produto já tem um grupo de sabores.');
  });
  test('nome repetido fica legível', () => {
    expect(mensagemDoErro({ code: '23505', message: 'duplicate key value violates unique constraint "opcoes_grupo_nome_key"' }))
      .toBe('Já existe uma opção com esse nome neste grupo.');
    expect(mensagemDoErro({ code: '23505', message: 'duplicate key value violates unique constraint "produto_embalagens_produto_nome_key"' }))
      .toBe('Já existe uma embalagem com esse nome neste produto.');
  });
});

describe('menu: Opções do cardápio', () => {
  test('só gerente, admin e Master', () => {
    expect(itensDeMenuPermitidos('equipe', false).has('opcoes')).toBe(false);
    expect(itensDeMenuPermitidos('gerente', false).has('opcoes')).toBe(true);
    expect(itensDeMenuPermitidos(null, true).has('opcoes')).toBe(true);
    expect(rotaPermitida('/opcoes', 'equipe', false)).toBe(false);
  });
});

describe('textos de confirmação com os grupos dependentes (T10 I3)', () => {
  const dados = {
    grupos: [{ id: 'trio', nome: 'Transformar em trio?' }, { id: 'refri', nome: 'Sabor do refri' }],
    opcoes: [{ id: 'sim', grupo_id: 'trio' }, { id: 'coca', grupo_id: 'refri' }],
    vinculos: [
      { produto_id: 'hamb', grupo_id: 'trio', ordem: 1, depende_opcao_id: null },
      { produto_id: 'hamb', grupo_id: 'refri', ordem: 2, depende_opcao_id: 'sim' },
      { produto_id: 'xbacon', grupo_id: 'refri', ordem: 2, depende_opcao_id: 'sim' },
    ],
  };
  const produtos = [{ id: 'hamb', descricao: 'Hambúrguer' }, { id: 'xbacon', descricao: 'X-Bacon' }];
  test('dependentesDasOpcoes lista grupo e produto, de qualquer produto', () => {
    expect(dependentesDasOpcoes(['sim'], dados, produtos)).toEqual(['Sabor do refri (Hambúrguer)', 'Sabor do refri (X-Bacon)']);
    expect(dependentesDasOpcoes(['coca'], dados, produtos)).toEqual([]);
  });
  test('excluir grupo avisa que os grupos dependentes de outros produtos também saem', () => {
    const t = avisoExcluirGrupo('Transformar em trio?', ['Sabor do refri (Hambúrguer)']);
    expect(t).toContain('Excluir o grupo Transformar em trio?');
    expect(t).toContain('também saem dos produtos: Sabor do refri (Hambúrguer)');
    expect(avisoExcluirGrupo('Molho', [])).not.toContain('também saem');
  });
  test('pausar avisa que os grupos dependentes deixam de aparecer; sem dependentes, nada a avisar', () => {
    expect(avisoPausar('a opção', 'Sim', ['Sabor do refri (Hambúrguer)']))
      .toBe('Pausar a opção Sim? Enquanto estiver pausada, deixam de aparecer os grupos que dependem dela: Sabor do refri (Hambúrguer).');
    expect(avisoPausar('o grupo', 'Molho', [])).toBeNull();
  });
});
