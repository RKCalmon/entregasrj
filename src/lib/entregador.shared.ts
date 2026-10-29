export const STATUS_ENTREGAS_ATIVAS = ["pendente", "recebido", "preparando", "em_rota"];
export const STATUS_HISTORICO_ENTREGAS = ["entregue"];

export function cargoEntregador(cargo: string | null | undefined) {
  return (cargo ?? "").trim().toLowerCase().includes("entregador");
}