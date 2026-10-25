export type EstadoAvisos = "carregando" | "ativo" | "pendente" | "bloqueado" | "indisponivel";

export function estadoDosAvisos(suportado: boolean, permissao: NotificationPermission, inscricaoSalva = false): EstadoAvisos {
  if (!suportado) return "indisponivel";
  if (permissao === "denied") return "bloqueado";
  return permissao === "granted" && inscricaoSalva ? "ativo" : "pendente";
}