-- Seed do banco local: duas lojas, onze pessoas e dados mínimos por loja.
-- Aplicado por scripts/db-local/reset.sh depois das migrações. Senha de todos: teste123.
--
-- O gatilho on_auth_user_created (handle_new_user) cria o profile a partir do
-- raw_user_meta_data (cpf, nome). Desde 0052 ele ignora role e deposito_id: o seed grava
-- loja principal, user_roles e usuario_depositos logo depois, e complementa cada persona.
-- user_roles fica como o sistema antigo gravaria (Diretor/Gerente -> admin/manager,
-- clientes -> cliente, demais -> staff), para a matriz mostrar a mudança.
\set ON_ERROR_STOP on

-- A migração cria uma loja padrão ("Depósito 10"); o seed usa só as lojas abaixo.
-- Triggers desligados só neste delete: a auditoria do próprio delete apontaria
-- para a loja que está sendo apagada (violaria a FK).
set session_replication_role = replica;
delete from public.auditoria;
delete from public.depositos where slug = 'deposito-10';
set session_replication_role = origin;

-- Lojas (o gatilho cria cargos padrão e tags de cada loja).
insert into public.depositos (id, nome, slug, ativo) values
  ('00000000-0000-0000-0000-0000000000a1', 'Loja Um',   'loja-um',   true),
  ('00000000-0000-0000-0000-0000000000a2', 'Loja Dois', 'loja-dois', true);

-- Pessoas: id, nome, e-mail, cpf, loja principal, papel antigo.
create temp table _pessoas (id uuid, persona text, nome text, cpf text, loja uuid, papel text);
insert into _pessoas values
  ('00000000-0000-0000-0000-0000000000b0','master',      'Master',        '12553244738','00000000-0000-0000-0000-0000000000a1','admin'),
  ('00000000-0000-0000-0000-0000000000b1','admin1',      'Admin Um',      '11111111111','00000000-0000-0000-0000-0000000000a1','admin'),
  ('00000000-0000-0000-0000-0000000000b2','gerente1',    'Gerente Um',    '22222222222','00000000-0000-0000-0000-0000000000a1','manager'),
  ('00000000-0000-0000-0000-0000000000b3','caixa1',      'Caixa Um',      '33333333333','00000000-0000-0000-0000-0000000000a1','staff'),
  ('00000000-0000-0000-0000-0000000000b4','entregador1', 'Entregador Um', '44444444444','00000000-0000-0000-0000-0000000000a1','staff'),
  ('00000000-0000-0000-0000-0000000000b5','caixa2',      'Caixa Dois',    '55555555555','00000000-0000-0000-0000-0000000000a2','staff'),
  ('00000000-0000-0000-0000-0000000000c1','clienteA',    'Cliente A',     '66666666666','00000000-0000-0000-0000-0000000000a1','cliente'),
  ('00000000-0000-0000-0000-0000000000c2','clienteB',    'Cliente B',     '77777777777','00000000-0000-0000-0000-0000000000a1','cliente'),
  ('00000000-0000-0000-0000-0000000000c3','clienteAmbas','Cliente Ambas', '88888888888','00000000-0000-0000-0000-0000000000a1','cliente'),
  ('00000000-0000-0000-0000-0000000000c4','misto',       'Misto',         '99999999999','00000000-0000-0000-0000-0000000000a1','cliente'),
  ('00000000-0000-0000-0000-0000000000c5','exfunc',      'Ex Funcionario','10101010101','00000000-0000-0000-0000-0000000000a1','cliente');

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change,
  email_change_token_current, reauthentication_token, phone_change, phone_change_token
)
select id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       -- O Master entra pelo CPF (e-mail <cpf>@gestao.local, como o app cria); os demais têm
       -- CPF de teste inválido e entram pelo celular do cadastro de funcionário ou cliente.
       case persona when 'master' then cpf || '@gestao.local' else persona || '@teste.local' end,
       crypt('teste123', gen_salt('bf')), now(),
       '{"provider":"email","providers":["email"]}'::jsonb,
       jsonb_build_object('nome', nome, 'cpf', cpf, 'role', papel,
                          'deposito_id', loja, 'must_change_password', false),
       now(), now(), '', '', '', '', '', '', '', ''
from _pessoas;

-- Desde 0052 o handle_new_user só cria o perfil (ignora role, deposito_id e cpf dos
-- metadados); o servidor grava os vínculos e o CPF. O seed grava o que o servidor gravaria:
-- CPF e loja principal no perfil, vínculo com ela e o papel antigo em user_roles.
update public.profiles p set cpf = x.cpf, deposito_id = x.loja, deposito_ativo_id = x.loja
from _pessoas x where x.id = p.id;
insert into public.user_roles (user_id, role)
select id, papel::public.app_role from _pessoas
on conflict do nothing;
insert into public.usuario_depositos (user_id, deposito_id)
select id, loja from _pessoas
on conflict do nothing;

-- O Master vive em super_admins (a migração só enxerga quem já existia antes dela).
insert into public.super_admins (user_id) values ('00000000-0000-0000-0000-0000000000b0')
on conflict do nothing;

-- Lojas extras de cada pessoa (a loja principal já foi vinculada acima).
insert into public.usuario_depositos (user_id, deposito_id) values
  ('00000000-0000-0000-0000-0000000000b0','00000000-0000-0000-0000-0000000000a2'),
  ('00000000-0000-0000-0000-0000000000b4','00000000-0000-0000-0000-0000000000a2'),
  ('00000000-0000-0000-0000-0000000000c3','00000000-0000-0000-0000-0000000000a2'),
  ('00000000-0000-0000-0000-0000000000c4','00000000-0000-0000-0000-0000000000a2')
on conflict do nothing;

-- Quem é só funcionário da L2 tem a L2 como loja principal.
update public.profiles set deposito_id = '00000000-0000-0000-0000-0000000000a2',
  deposito_ativo_id = '00000000-0000-0000-0000-0000000000a2'
where id = '00000000-0000-0000-0000-0000000000b5';
delete from public.usuario_depositos
where user_id = '00000000-0000-0000-0000-0000000000b5'
  and deposito_id = '00000000-0000-0000-0000-0000000000a1';

-- Funcionários (cargo = o da loja com aquele nome).
-- Celular só com dígitos e que não é um CPF válido (11 dígitos que passam no dígito
-- verificador o login trata como CPF): é por ele que a equipe entra no app local.
insert into public.funcionarios (user_id, nome, cpf, telefone, deposito_id, cargo_id, ativo)
select p.id, p.nome, p.cpf, l.telefone, l.loja,
       (select c.id from public.cargos c where c.deposito_id = l.loja and c.nome = l.cargo),
       l.ativo
from (values
  ('admin1',      '00000000-0000-0000-0000-0000000000a1'::uuid, 'Diretor',    '11990000001', true),
  ('gerente1',    '00000000-0000-0000-0000-0000000000a1'::uuid, 'Gerente',    '11990000008', true),
  ('caixa1',      '00000000-0000-0000-0000-0000000000a1'::uuid, 'Caixa',      '11990000003', true),
  ('entregador1', '00000000-0000-0000-0000-0000000000a1'::uuid, 'Entregador', '11990000004', true),
  ('entregador1', '00000000-0000-0000-0000-0000000000a2'::uuid, 'Entregador', '11990000004', true),
  ('caixa2',      '00000000-0000-0000-0000-0000000000a2'::uuid, 'Caixa',      '11990000005', true),
  ('misto',       '00000000-0000-0000-0000-0000000000a2'::uuid, 'Atendente',  '11990000006', true),
  ('exfunc',      '00000000-0000-0000-0000-0000000000a1'::uuid, 'Atendente',  '11990000007', false)
) as l(persona, loja, cargo, telefone, ativo)
join _pessoas p on p.persona = l.persona;

-- Clientes (cada pessoa-cliente com login; um cliente sem login na L2).
insert into public.clientes (id, nome, cpf, telefone, deposito_id, portal_usuario_id, pode_pedir_app, pode_comprar_fiado, limite_fiado) values
  ('00000000-0000-0000-0000-0000000000e1','Cliente A',    '66666666666','11981000001','00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000c1', true, true, 500),
  ('00000000-0000-0000-0000-0000000000e2','Cliente B',    '77777777777','11981000002','00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000c2', true, true, 500),
  ('00000000-0000-0000-0000-0000000000e3','Cliente Ambas','88888888888','11981000003','00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000c3', true, true, 500),
  ('00000000-0000-0000-0000-0000000000e6','Cliente Ambas','88888888888','11981000003','00000000-0000-0000-0000-0000000000a2','00000000-0000-0000-0000-0000000000c3', true, true, 500),
  ('00000000-0000-0000-0000-0000000000e4','Misto',        '99999999999','11981000004','00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000c4', true, true, 500),
  ('00000000-0000-0000-0000-0000000000e5','Ex Funcionario','10101010101','11981000005','00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000c5', true, true, 500),
  ('00000000-0000-0000-0000-0000000000e7','Cliente L2',   '12121212121','11981000007','00000000-0000-0000-0000-0000000000a2', null, true, true, 500);

-- Configuração, caixa aberto (libera entregas) e um produto por loja.
insert into public.empresa_config (deposito_id) values
  ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000a2');
insert into public.caixa_sessoes (id, aberto_por, status, valor_abertura, deposito_id) values
  ('00000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-0000000000b1','aberta',0,'00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000f2','00000000-0000-0000-0000-0000000000b5','aberta',0,'00000000-0000-0000-0000-0000000000a2');
insert into public.produtos (id, codigo, descricao, preco_venda, preco_custo, estoque_atual, deposito_id) values
  ('00000000-0000-0000-0000-0000000000d1','P1','Produto L1', 10, 5, 100,'00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000d2','P1','Produto L2', 10, 5, 100,'00000000-0000-0000-0000-0000000000a2');

-- Vendas finalizadas (duas por loja), itens, fiado, pedidos do app, entregas, pagamentos.
insert into public.vendas (id, tipo, status, cliente_id, sessao_caixa_id, vendedor_id, subtotal, total, forma_pagamento, finalizada_em, deposito_id) values
  ('00000000-0000-0000-0000-000000000a11','entrega','finalizada','00000000-0000-0000-0000-0000000000e1','00000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-0000000000b1',10,10,'fiado',now(),'00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-000000000a12','balcao', 'finalizada','00000000-0000-0000-0000-0000000000e2','00000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-0000000000b1',10,10,'fiado',now(),'00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-000000000a21','entrega','finalizada','00000000-0000-0000-0000-0000000000e6','00000000-0000-0000-0000-0000000000f2','00000000-0000-0000-0000-0000000000b5',10,10,'fiado',now(),'00000000-0000-0000-0000-0000000000a2'),
  ('00000000-0000-0000-0000-000000000a22','balcao', 'finalizada','00000000-0000-0000-0000-0000000000e7','00000000-0000-0000-0000-0000000000f2','00000000-0000-0000-0000-0000000000b5',10,10,'fiado',now(),'00000000-0000-0000-0000-0000000000a2');

insert into public.venda_itens (venda_id, produto_id, quantidade, preco_unitario, deposito_id)
select v.id, case v.deposito_id when '00000000-0000-0000-0000-0000000000a1' then '00000000-0000-0000-0000-0000000000d1'::uuid else '00000000-0000-0000-0000-0000000000d2'::uuid end,
       1, 10, v.deposito_id
from public.vendas v;

insert into public.cliente_lancamentos (cliente_id, tipo, valor, descricao, venda_id, deposito_id)
select v.cliente_id, 'debito', 10, 'Fiado do seed', v.id, v.deposito_id from public.vendas v;

-- Pedidos do app com um item, como o servidor grava (itensPedidoSchema exige ao menos um):
-- um pedido sem itens não existe em produção e reaparecia em toda tela da equipe.
insert into public.pedidos_app (cliente_id, cliente_nome, cliente_telefone, itens, total, status, forma_pagamento, deposito_id) values
  ('00000000-0000-0000-0000-0000000000e1','Cliente A','11981000001','[{"produto_id":"00000000-0000-0000-0000-0000000000d1","descricao":"Produto L1","unidade":"UN","quantidade":1,"preco":10,"modo_preco":"deposito","embalagem_id":null,"unidades_estoque":1,"escolhas":null,"observacao":null}]'::jsonb,10,'pendente','dinheiro','00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000e6','Cliente Ambas','11981000003','[{"produto_id":"00000000-0000-0000-0000-0000000000d2","descricao":"Produto L2","unidade":"UN","quantidade":1,"preco":10,"modo_preco":"deposito","embalagem_id":null,"unidades_estoque":1,"escolhas":null,"observacao":null}]'::jsonb,10,'pendente','dinheiro','00000000-0000-0000-0000-0000000000a2');

-- Entregas das vendas de clienteA (L1) e clienteAmbas (L2), ambas com o entregador1.
insert into public.entregas (venda_id, destinatario, status, entregador_id, deposito_id)
select v.id, 'Destinatario', 'pendente',
       (select f.id from public.funcionarios f where f.user_id = '00000000-0000-0000-0000-0000000000b4' and f.deposito_id = v.deposito_id),
       v.deposito_id
from public.vendas v where v.tipo = 'entrega';

insert into public.pagamentos (descricao, valor, vencimento, deposito_id) values
  ('Conta L1', 100, current_date, '00000000-0000-0000-0000-0000000000a1'),
  ('Conta L2', 100, current_date, '00000000-0000-0000-0000-0000000000a2');

-- Endereços de clientes (clienteA e clienteB, L1) e inscrições de aviso (clienteA e caixa1).
insert into public.cliente_enderecos (cliente_id, logradouro, numero, bairro, cidade, uf, deposito_id) values
  ('00000000-0000-0000-0000-0000000000e1','Rua A','1','Centro','Cidade','SP','00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000e2','Rua B','2','Centro','Cidade','SP','00000000-0000-0000-0000-0000000000a1');
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values
  ('00000000-0000-0000-0000-0000000000c1','https://push.teste/clienteA','p256dh-a','auth-a'),
  ('00000000-0000-0000-0000-0000000000b3','https://push.teste/caixa1','p256dh-c','auth-c');

-- I1: celulares de cada conta em app_metadata.telefones, como 0052 (7b) faz com as contas que
-- já existem ao ser aplicada (o seed cria as contas depois das migrações).
UPDATE auth.users u
   SET raw_app_meta_data = coalesce(u.raw_app_meta_data, '{}'::jsonb) || jsonb_build_object('telefones', coalesce((
     SELECT jsonb_agg(DISTINCT s.d ORDER BY s.d) FROM (
       SELECT regexp_replace(coalesce(x.v,''),'\D','','g') AS d
         FROM public.clientes c, LATERAL (VALUES (c.telefone),(c.whatsapp)) x(v) WHERE c.portal_usuario_id = u.id
       UNION ALL
       SELECT regexp_replace(coalesce(x.v,''),'\D','','g')
         FROM public.funcionarios f, LATERAL (VALUES (f.telefone),(f.whatsapp)) x(v) WHERE f.user_id = u.id
     ) s WHERE length(s.d) >= 10), '[]'::jsonb))
 WHERE NOT (coalesce(u.raw_app_meta_data, '{}'::jsonb) ? 'telefones');

-- Auditoria gerada pelo próprio seed não interessa aos testes.
delete from public.auditoria;
