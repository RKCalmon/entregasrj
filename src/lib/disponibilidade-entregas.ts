export const MENSAGEM_ENTREGAS_PAUSADAS = "Não estamos fazendo entregas nesse momento, tente mais tarde.";

export function podeReceberEntregas(caixaAberto: boolean, habilitadas: boolean = true) {
  return caixaAberto && habilitadas;
}