export function telefoneClienteMudou(telefone: string, original: string | null) {
  return original === null || telefone.replace(/\D/g, "") !== original.replace(/\D/g, "");
}

/**
 * "Este telefone já está cadastrado?" do cadastro público só consulta com o celular completo
 * (11 dígitos): cada consulta conta no limite de tentativas (5/min por telefone).
 */
export function consultaTelefoneAtiva(ativo: boolean, slug: string | undefined, telefone: string): boolean {
  return ativo && !!slug && /^\d{11}$/.test(telefone.replace(/\D/g, ""));
}

/**
 * Estado mostrado no cadastro. Limite de tentativas estourado conta como "não sei": mostra a
 * mensagem, não bloqueia o botão e a checagem do cadastro no servidor decide.
 */
export function estadoTelefoneCadastro(q: { enabled: boolean; carregando: boolean; erro: unknown; cadastrado: boolean | undefined }): {
  bloqueado: boolean; mensagem: string; cadastrado: boolean;
} {
  if (!q.enabled) return { bloqueado: false, mensagem: "", cadastrado: false };
  if (q.carregando) return { bloqueado: true, mensagem: "Verificando telefone...", cadastrado: false };
  if (q.erro) {
    const mensagem = String((q.erro as Error)?.message ?? "");
    if (mensagem.startsWith("Muitas tentativas")) return { bloqueado: false, mensagem, cadastrado: false };
    return { bloqueado: true, mensagem: "Não foi possível verificar o telefone. Tente novamente.", cadastrado: false };
  }
  if (q.cadastrado === true) {
    return { bloqueado: true, mensagem: "Este telefone já está cadastrado neste estabelecimento. Utilize o cadastro existente.", cadastrado: true };
  }
  return { bloqueado: false, mensagem: "", cadastrado: false };
}
