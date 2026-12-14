import { meuCadastroDeEquipeFn } from "@/lib/pedido-convidado.functions";

/**
 * Cadastro de equipe (funcionários) do usuário logado no estabelecimento ativo. Usado por
 * telas do portal quando a pessoa não é cliente — ex.: o entregador em "Meus dados" e o
 * funcionário que faz um pedido para si. Desde 0051 só o gerente lê funcionarios pela
 * sessão, então o cadastro vem do servidor (ligado pela conta, na loja ativa).
 */
export async function buscarFuncionarioDoUsuario(): Promise<any | null> {
  return (await meuCadastroDeEquipeFn()) ?? null;
}
