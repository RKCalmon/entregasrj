ALTER TABLE public.empresa_config ADD COLUMN IF NOT EXISTS mensagem_boas_vindas text NOT NULL DEFAULT 'Olá {cliente},

Você está cadastrado em nosso sistema. Para ter acesso é só digitar o número do seu celular, com DDD (ex. 21999999999) e a sua senha inicial é 123456.

Clique no link abaixo e siga as instruções.

www.entregas.net.br/instalar';