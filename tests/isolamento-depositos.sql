-- Deve retornar 0 em todas as colunas: nenhum vínculo entre depósitos diferentes.
select
 (select count(*) from venda_itens vi join produtos p on p.id=vi.produto_id where p.deposito_id<>vi.deposito_id) itens_produto,
 (select count(*) from vendas v join clientes c on c.id=v.cliente_id where c.deposito_id<>v.deposito_id) venda_cliente,
 (select count(*) from entregas e join funcionarios f on f.id=e.entregador_id where f.deposito_id<>e.deposito_id) entrega_entregador,
 (select count(*) from produtos p join categorias c on c.id=p.categoria_id where c.deposito_id<>p.deposito_id) produto_categoria,
 (select count(*) from produtos p join tags t on t.id=p.tag_id where t.deposito_id<>p.deposito_id) produto_tag;
