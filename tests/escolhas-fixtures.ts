import type { RetratoEscolhas, RetratoOpcao } from '../src/lib/opcoes.shared';

// Retratos como o banco grava (item_preco_calcular, 0067), para os testes de leitura (Task 8).
const id = (s: string) => `00000000-0000-0000-0000-${s}`;
const opcao = (s: string, nome: string, acrescimo = 0): RetratoOpcao =>
  ({ opcao_id: id(s), nome, quantidade: 1, acrescimo, produto_id: null });

/** Exemplo 1 do spec: Monte sua massa com Penne, 29,90 + Camarão 7 + Frango desfiado 3 = 39,90. */
export const retratoMassa: RetratoEscolhas = {
  v: 1, preco_base: 29.9, embalagem: null, regra_sabores: null, acrescimo: 10,
  grupos: [
    { grupo_id: id('b30000000101'), nome: 'Massa', tipo: 'comum', valor: 0, opcoes: [opcao('b30000001005', 'Penne')] },
    { grupo_id: id('b30000000102'), nome: 'Acompanhamentos', tipo: 'comum', valor: 10, opcoes: [
      opcao('b30000001101', 'Alho'), opcao('b30000001104', 'Bacon'), opcao('b30000001109', 'Milho'),
      opcao('b30000001114', 'Tomate'), opcao('b30000001115', 'Camarão', 7), opcao('b30000001117', 'Frango desfiado', 3)] },
    { grupo_id: id('b30000000103'), nome: 'Molho', tipo: 'comum', valor: 0, opcoes: [opcao('b30000001204', 'Sugo')] },
    { grupo_id: id('b30000000104'), nome: 'Parmesão', tipo: 'comum', valor: 0, opcoes: [opcao('b30000001301', 'Sim')] },
  ],
};

/** Exemplo 4 do spec: Brahma no Engradado 24. */
export const retratoEngradado: RetratoEscolhas = {
  v: 1, preco_base: 179.9, embalagem: { id: id('b30000000006'), nome: 'Engradado 24', unidades: 24 },
  regra_sabores: null, acrescimo: 0, grupos: [],
};

/** As linhas que toda tela desenha abaixo da massa com a observação "sem cebola". */
export const linhasMassa = [
  'Massa: Penne', 'Acompanhamentos: Alho, Bacon, Milho, Tomate', '+ Camarão', '+ Frango desfiado',
  'Molho: Sugo', 'Parmesão: Sim', 'OBS: sem cebola',
];
