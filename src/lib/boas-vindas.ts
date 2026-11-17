/**
 * Mensagem de boas-vindas enviada pelo WhatsApp ao cliente cadastrado.
 * O texto padrão é editável por estabelecimento (empresa_config.mensagem_boas_vindas)
 * e o marcador {cliente} é substituído pelo nome do cliente no envio.
 */
export const MENSAGEM_BOAS_VINDAS_PADRAO = `Olá {cliente},

Você está cadastrado em nosso sistema. Para ter acesso é só digitar o número do seu celular, com DDD (ex. 21999999999) e a senha escolhida no cadastro ou a senha provisória informada pelo estabelecimento.

Clique no link abaixo e siga as instruções.

www.entregas.net.br/instalar`;

export function montarMensagemBoasVindas(template: string, nomeCliente: string): string {
  return template.replaceAll("{cliente}", nomeCliente);
}

/** Monta o link wa.me com a mensagem; retorna null quando não há número válido. */
export function linkWhatsAppBoasVindas(fone: string, mensagem: string): string | null {
  const digits = fone.replace(/\D/g, "");
  if (digits.length < 10) return null;
  const numero = digits.length <= 11 ? `55${digits}` : digits;
  return `https://wa.me/${numero}?text=${encodeURIComponent(mensagem)}`;
}
