import { meuCadastroDeEquipeFn } from "@/lib/pedido.functions";

/**
 * Cadastro de equipe (funcionários) do usuário logado no estabelecimento informado. Usado em
 * "Meus dados" quando a pessoa não é cliente — ex.: o entregador. Desde 0051 só o gerente lê
 * funcionarios pela sessão, então o cadastro vem do servidor (ligado pela conta).
 */
export async function buscarFuncionarioDoUsuario(depositoId: string): Promise<any | null> {
  return (await meuCadastroDeEquipeFn({ data: { depositoId } })) ?? null;
}
