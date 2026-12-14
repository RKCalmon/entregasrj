-- Seed do Bloco 3 (estrutura do pedido), aplicado pelo reset.sh DEPOIS do seed-bloco2.sql,
-- só quando a tabela opcao_grupos existe (a 0066 foi aplicada). Tudo na L1, com UUIDs fixos
-- de prefixo b3. Os mesmos dados estão em tests/pedido-opcoes.sql (bloco "DADOS DO BLOCO 3"):
-- ao mudar um, mude o outro. Tudo com ON CONFLICT DO NOTHING, para o teste rodar igual com ou
-- sem este seed aplicado.
--
-- Produtos: Monte sua massa (b3…01), Pizza (b3…02), Hambúrguer (b3…03), Coca lata (b3…04),
-- Brahma 600 ml (b3…05) com o Engradado 24 (b3…06).

-- Tag dos pratos (os produtos de cozinha não são "bebidas") e categorias.
insert into public.tags (id, deposito_id, nome, modo_preco, habilitada, ordem) values
  ('00000000-0000-0000-0000-b30000000021', '00000000-0000-0000-0000-0000000000a1', 'COZINHA', 'deposito', true, 3)
on conflict do nothing;

insert into public.categorias (id, deposito_id, nome, prefixo, imprime_cozinha) values
  ('00000000-0000-0000-0000-b30000000011', '00000000-0000-0000-0000-0000000000a1', 'Massas',  31, true),
  ('00000000-0000-0000-0000-b30000000012', '00000000-0000-0000-0000-0000000000a1', 'Pizzas',  32, true),
  ('00000000-0000-0000-0000-b30000000013', '00000000-0000-0000-0000-0000000000a1', 'Lanches', 33, true),
  ('00000000-0000-0000-0000-b30000000014', '00000000-0000-0000-0000-0000000000a1', 'Bebidas', 34, false)
on conflict do nothing;

insert into public.produtos (id, deposito_id, codigo, descricao, categoria_id, categoria, preco_custo, preco_venda,
                             estoque_atual, mostrar_cardapio, mostrar_app) values
  ('00000000-0000-0000-0000-b30000000001', '00000000-0000-0000-0000-0000000000a1', 'B301', 'Monte sua massa',
   '00000000-0000-0000-0000-b30000000011', 'Massas', 0, 29.90, 0, true, true),
  ('00000000-0000-0000-0000-b30000000002', '00000000-0000-0000-0000-0000000000a1', 'B302', 'Pizza',
   '00000000-0000-0000-0000-b30000000012', 'Pizzas', 0, 0, 0, true, true),
  ('00000000-0000-0000-0000-b30000000003', '00000000-0000-0000-0000-0000000000a1', 'B303', 'Hambúrguer',
   '00000000-0000-0000-0000-b30000000013', 'Lanches', 0, 27.90, 0, true, true),
  ('00000000-0000-0000-0000-b30000000004', '00000000-0000-0000-0000-0000000000a1', 'B304', 'Coca lata',
   '00000000-0000-0000-0000-b30000000014', 'Bebidas', 0, 6.00, 20, true, true),
  ('00000000-0000-0000-0000-b30000000005', '00000000-0000-0000-0000-0000000000a1', 'B305', 'Brahma 600 ml',
   '00000000-0000-0000-0000-b30000000014', 'Bebidas', 0, 7.99, 48, true, true)
on conflict do nothing;

insert into public.produto_tags (produto_id, tag_id, deposito_id)
select p.id, coalesce(t21.id, tb.id), '00000000-0000-0000-0000-0000000000a1'
  from (values ('00000000-0000-0000-0000-b30000000001'::uuid, true), ('00000000-0000-0000-0000-b30000000002', true),
               ('00000000-0000-0000-0000-b30000000003', true), ('00000000-0000-0000-0000-b30000000004', false),
               ('00000000-0000-0000-0000-b30000000005', false)) p(id, cozinha)
  left join public.tags t21 on p.cozinha and t21.id = '00000000-0000-0000-0000-b30000000021'
  left join public.tags tb on not p.cozinha and tb.deposito_id = '00000000-0000-0000-0000-0000000000a1'
                          and tb.nome = 'BEBIDAS SEM GELO'
 where coalesce(t21.id, tb.id) is not null
on conflict do nothing;

insert into public.produto_embalagens (id, deposito_id, produto_id, nome, unidades, preco, ordem) values
  ('00000000-0000-0000-0000-b30000000006', '00000000-0000-0000-0000-0000000000a1',
   '00000000-0000-0000-0000-b30000000005', 'Engradado 24', 24, 179.90, 1)
on conflict do nothing;

-- Grupos.
insert into public.opcao_grupos (id, deposito_id, nome, instrucao, tipo, minimo, maximo, permite_repetir) values
  ('00000000-0000-0000-0000-b30000000101', '00000000-0000-0000-0000-0000000000a1', 'Massa',           'Escolha 1',     'comum',   1, 1, false),
  ('00000000-0000-0000-0000-b30000000102', '00000000-0000-0000-0000-0000000000a1', 'Acompanhamentos', 'Escolha até 6', 'comum',   0, 6, false),
  ('00000000-0000-0000-0000-b30000000103', '00000000-0000-0000-0000-0000000000a1', 'Molho',           'Escolha 1',     'comum',   1, 1, false),
  ('00000000-0000-0000-0000-b30000000104', '00000000-0000-0000-0000-0000000000a1', 'Parmesão',        'Queijo parmesão ralado?', 'comum', 1, 1, false),
  ('00000000-0000-0000-0000-b30000000111', '00000000-0000-0000-0000-0000000000a1', 'Tamanho',         'Escolha 1',     'comum',   1, 1, false),
  ('00000000-0000-0000-0000-b30000000112', '00000000-0000-0000-0000-0000000000a1', 'Sabores',         'Até 2 sabores', 'sabores', 1, 2, false),
  ('00000000-0000-0000-0000-b30000000113', '00000000-0000-0000-0000-0000000000a1', 'Borda',           null,            'comum',   0, 1, false),
  ('00000000-0000-0000-0000-b30000000121', '00000000-0000-0000-0000-0000000000a1', 'Transformar em trio?', null,       'comum',   0, 1, false),
  ('00000000-0000-0000-0000-b30000000122', '00000000-0000-0000-0000-0000000000a1', 'Sabor do refri',  'Escolha 1',     'comum',   1, 1, false)
on conflict do nothing;

-- Opções (id, grupo, nome, ordem, acréscimo, produto que a opção baixa do estoque).
insert into public.opcoes (id, deposito_id, grupo_id, nome, ordem, acrescimo, produto_id)
select ('00000000-0000-0000-0000-' || o.id)::uuid, '00000000-0000-0000-0000-0000000000a1',
       ('00000000-0000-0000-0000-' || o.grupo)::uuid, o.nome, o.ordem, o.acrescimo,
       nullif(o.produto, '')::uuid
  from (values
    ('b30000001001', 'b30000000101', 'Espaguete', 1, 0, ''),
    ('b30000001002', 'b30000000101', 'Fetuccine', 2, 0, ''),
    ('b30000001003', 'b30000000101', 'Nhoque',    3, 0, ''),
    ('b30000001004', 'b30000000101', 'Fusilli',   4, 0, ''),
    ('b30000001005', 'b30000000101', 'Penne',     5, 0, ''),
    ('b30000001101', 'b30000000102', 'Alho',             1, 0, ''),
    ('b30000001102', 'b30000000102', 'Alho poró',        2, 0, ''),
    ('b30000001103', 'b30000000102', 'Azeitona',         3, 0, ''),
    ('b30000001104', 'b30000000102', 'Bacon',            4, 0, ''),
    ('b30000001105', 'b30000000102', 'Calabresa',        5, 0, ''),
    ('b30000001106', 'b30000000102', 'Cebola',           6, 0, ''),
    ('b30000001107', 'b30000000102', 'Champignon',       7, 0, ''),
    ('b30000001108', 'b30000000102', 'Ervilha',          8, 0, ''),
    ('b30000001109', 'b30000000102', 'Milho',            9, 0, ''),
    ('b30000001110', 'b30000000102', 'Mix de pimentões', 10, 0, ''),
    ('b30000001111', 'b30000000102', 'Mussarela',        11, 0, ''),
    ('b30000001112', 'b30000000102', 'Ovo de codorna',   12, 0, ''),
    ('b30000001113', 'b30000000102', 'Presunto',         13, 0, ''),
    ('b30000001114', 'b30000000102', 'Tomate',           14, 0, ''),
    ('b30000001115', 'b30000000102', 'Camarão',          15, 7.00, ''),
    ('b30000001116', 'b30000000102', 'Tiras de carne',   16, 7.00, ''),
    ('b30000001117', 'b30000000102', 'Frango desfiado',  17, 3.00, ''),
    ('b30000001201', 'b30000000103', 'Branco',         1, 0, ''),
    ('b30000001202', 'b30000000103', 'Bolonhesa',      2, 0, ''),
    ('b30000001203', 'b30000000103', 'Quatro queijos', 3, 0, ''),
    ('b30000001204', 'b30000000103', 'Sugo',           4, 0, ''),
    ('b30000001301', 'b30000000104', 'Sim', 1, 0, ''),
    ('b30000001302', 'b30000000104', 'Não', 2, 0, ''),
    ('b30000002001', 'b30000000111', 'Pequena', 1, 0, ''),
    ('b30000002002', 'b30000000111', 'Média',   2, 0, ''),
    ('b30000002003', 'b30000000111', 'Grande',  3, 0, ''),
    ('b30000002101', 'b30000000112', 'Camarão com catupiry', 1, 0, ''),
    ('b30000002102', 'b30000000112', 'Presunto',             2, 0, ''),
    ('b30000002103', 'b30000000112', 'Teste A',              3, 0, ''),
    ('b30000002104', 'b30000000112', 'Teste B',              4, 0, ''),
    ('b30000002201', 'b30000000113', 'Catupiry', 1, 0, ''),
    ('b30000003001', 'b30000000121', 'Sim', 1, 13.00, ''),
    ('b30000003101', 'b30000000122', 'Coca-Cola lata', 1, 0, '00000000-0000-0000-0000-b30000000004')
  ) o(id, grupo, nome, ordem, acrescimo, produto)
on conflict do nothing;

-- Preço de cada sabor e da borda conforme o tamanho.
insert into public.opcao_precos (opcao_id, quando_opcao_id, acrescimo, deposito_id)
select ('00000000-0000-0000-0000-' || x.opcao)::uuid, ('00000000-0000-0000-0000-' || x.quando)::uuid,
       x.acrescimo, '00000000-0000-0000-0000-0000000000a1'
  from (values
    ('b30000002101', 'b30000002001', 48.90), ('b30000002101', 'b30000002002', 54.90), ('b30000002101', 'b30000002003', 62.90),
    ('b30000002102', 'b30000002001', 34.90), ('b30000002102', 'b30000002002', 40.90), ('b30000002102', 'b30000002003', 46.90),
    ('b30000002103', 'b30000002003', 40.95),
    ('b30000002104', 'b30000002003', 33.90),
    ('b30000002201', 'b30000002001', 8.90),  ('b30000002201', 'b30000002002', 11.90), ('b30000002201', 'b30000002003', 14.90)
  ) x(opcao, quando, acrescimo)
on conflict do nothing;

-- Grupos de cada produto (o do trio antes do sabor do refri, que depende dele).
insert into public.produto_opcao_grupos (produto_id, grupo_id, ordem, depende_opcao_id, deposito_id)
select ('00000000-0000-0000-0000-' || v.produto)::uuid, ('00000000-0000-0000-0000-' || v.grupo)::uuid, v.ordem,
       nullif(v.depende, '')::uuid, '00000000-0000-0000-0000-0000000000a1'
  from (values
    ('b30000000001', 'b30000000101', 1, ''),
    ('b30000000001', 'b30000000102', 2, ''),
    ('b30000000001', 'b30000000103', 3, ''),
    ('b30000000001', 'b30000000104', 4, ''),
    ('b30000000002', 'b30000000111', 1, ''),
    ('b30000000002', 'b30000000112', 2, ''),
    ('b30000000002', 'b30000000113', 3, ''),
    ('b30000000003', 'b30000000121', 1, ''),
    ('b30000000003', 'b30000000122', 2, '00000000-0000-0000-0000-b30000003001')
  ) v(produto, grupo, ordem, depende)
 order by v.produto, v.ordem
on conflict do nothing;

-- A L1 imprime a comanda da cozinha.
update public.empresa_config set comanda_cozinha = true
 where deposito_id = '00000000-0000-0000-0000-0000000000a1' and not comanda_cozinha;
