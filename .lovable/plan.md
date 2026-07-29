
# Sistema Multi-Depósito

Transformar o sistema atual em multi-tenant, permitindo vários depósitos com dados totalmente isolados (clientes, equipe, produtos, vendas, caixa, entregas, cortesias, fiado, configurações etc.).

## Regras aprovadas
- **Identificação do tenant:** após login, se o usuário pertencer a mais de um depósito, aparece um seletor. Caso pertença a apenas um, entra direto.
- **Super Admin:** apenas o Master atual (CPF 12553244738) cria novos depósitos e o Diretor inicial de cada um.
- **Clientes:** um cliente pertence a apenas um depósito (mesmo CPF/telefone pode existir em depósitos diferentes como cadastros separados).
- **Dados atuais:** migrados integralmente para um depósito padrão chamado **"Depósito 10"**.

## 1. Banco de dados

Nova tabela e coluna de tenant em todas as tabelas operacionais.

```
depositos
  id uuid pk
  nome text
  slug text unique
  ativo boolean
  created_at, updated_at

usuario_depositos          -- vínculo usuário ↔ depósito (+ papel opcional)
  user_id uuid
  deposito_id uuid
  role app_role
  PRIMARY KEY (user_id, deposito_id)
```

Adicionar `deposito_id uuid NOT NULL` (com FK para `depositos`) em:
`profiles, funcionarios, cargos, clientes, cliente_enderecos, cliente_lancamentos,
produtos, categorias, subcategorias, fornecedores, vendas, venda_itens,
entregas, caixa_sessoes, caixa_movimentos, estoque_movimentos,
cortesias, cortesia_itens, notificacoes, pedidos_app, empresa_config`.

`empresa_config`: deixa de ser linha única (`id boolean = true`); passa a ter uma linha por depósito.

### RLS
Nova função `public.pertence_deposito(_user_id uuid, _deposito_id uuid)` (SECURITY DEFINER, consulta `usuario_depositos`) + função `public.is_super_admin(_user_id uuid)` (checa CPF Master).

Todas as políticas de tabelas com `deposito_id` passam a exigir `pertence_deposito(auth.uid(), deposito_id)`. Super admin vê tudo. `depositos` e `usuario_depositos` só o super admin gerencia; usuários leem apenas seus próprios vínculos.

### Migração dos dados existentes
- Cria depósito "Depósito 10" (slug `deposito-10`).
- Preenche `deposito_id` em todas as linhas existentes com esse ID (default temporário → `NOT NULL` → remove default).
- Cria vínculo `usuario_depositos` para todos os usuários existentes apontando para "Depósito 10".

## 2. Sessão/tenant no frontend

- Novo hook `useDepositoAtual()` guarda o `deposito_id` selecionado em `localStorage` + contexto React.
- Nova rota `/selecionar-deposito` (dentro de `_authenticated`) que:
  - lista os depósitos do usuário via server fn autenticada;
  - se houver apenas 1, redireciona automaticamente;
  - se >1, mostra cards para escolher.
- `_authenticated/route.tsx`: se não houver `deposito_id` selecionado (e não for super admin em modo global), redireciona para `/selecionar-deposito`.
- Header ganha indicador com nome do depósito atual + botão "trocar depósito".

## 3. Ajustes nas queries/mutations

Todas as leituras e escritas passam a filtrar/preencher `deposito_id = depositoAtual`:
- Hooks: `useEmpresa`, `useCaixaAberto`, `useClientePortal`, `useSystemBlocked`, `useRealtimeSync` (filtra canais por depósito).
- Telas: `clientes`, `produtos`, `categorias` (+ subcategorias), `equipe`, `cargos`, `fornecedores`, `pdv`, `comandas`, `entregas`, `caixa`, `cortesias`, `fiado`, `relatorios`, `configuracoes`, dashboard (`index.tsx`).
- Funções SQL (`abrir_caixa`, `finalizar_venda`, `cancelar_venda`, `fechar_caixa`, `registrar_pagamento_fiado`, `gerar_codigo_produto`, `handle_new_user`) recebem/derivam `deposito_id` e escrevem já com ele.
- Server functions públicas (`portal-publico`, `cadastro-publico`, `auth-login`, `usuarios`) passam a exigir/receber `deposito_id` (para o portal público, via slug na URL, ex.: `/portal/pedido?d=deposito-10`).

## 4. Gestão de depósitos (Master)

Nova aba em Configurações (visível só ao super admin): **"Depósitos"** onde ele pode:
- Listar/criar/desativar depósitos (nome, slug).
- Cadastrar o Diretor inicial de cada depósito (cria usuário auth + `profiles` + `user_roles=admin` + `usuario_depositos` para aquele depósito, senha inicial `123456`).

O cadastro de equipe/clientes existente passa a gravar automaticamente o `deposito_id` do depósito atual + vínculo em `usuario_depositos`.

## 5. Portal do cliente

- URL pública `/portal/pedido` continua funcionando, mas exige/recebe o slug do depósito (`/portal/pedido/:slug` ou `?d=slug`). Sem slug, mostra tela para escolher o depósito.
- Clientes autenticados são atrelados a um único depósito; o portal usa esse depósito.

## 6. Escopo mantido igual

- Regras de senha, papéis (admin/manager/staff/cliente), fluxos de venda, cortesia, entrega, cardápio, relatórios permanecem — só ganham a dimensão `deposito_id`.
- Nenhuma alteração visual grande além do seletor de depósito e do indicador no header.

## 7. Entregáveis por etapa

1. Migração SQL (tabelas `depositos`, `usuario_depositos`, colunas, RLS, funções, seed do "Depósito 10", vínculo de usuários existentes).
2. Ajuste das RPCs (`finalizar_venda` etc.) para respeitar `deposito_id`.
3. Contexto/hook de depósito + rota `/selecionar-deposito` + header + gate no layout autenticado.
4. Refactor incremental das telas e hooks para filtrar/inserir por depósito.
5. Tela "Depósitos" (super admin) para criar novos depósitos e Diretor inicial.
6. Portal público adaptado ao slug.
7. Testes manuais: criar segundo depósito, cadastrar equipe/produto/cliente, fazer venda/entrega e confirmar isolamento total dos dados.

## Notas técnicas
- Migração longa; será executada em uma única transação por depender de `NOT NULL` + backfill.
- `empresa_config` passa a ter PK `deposito_id` (remove `id boolean`); código que lê "config única" será trocado por "config do depósito atual".
- Realtime: canais continuam globais, mas queries locais filtram por `deposito_id`, evitando vazamento visual.
- Cache do React Query passa a incluir `deposito_id` nas queryKeys para não misturar dados ao trocar de depósito.
