/**
 * Caminho de uma imagem enviada pelas telas da equipe (buckets empresa e produtos): sempre
 * dentro da pasta da loja ativa, <deposito_id>/<pasta>/<instante>.<extensão>. O banco (0055)
 * só deixa gravar na pasta da loja ativa; a subpasta logo/ é só de gerente ou admin.
 */
export type PastaDeImagem = "logo" | "categorias" | "produtos";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function caminhoDaImagemDaLoja(depositoId: string | null | undefined, pasta: PastaDeImagem, nomeDoArquivo: string, agora = Date.now()): string {
  if (!depositoId || !UUID.test(depositoId)) throw new Error("Selecione a loja antes de enviar a imagem.");
  const partes = String(nomeDoArquivo ?? "").split(".");
  const bruta = partes.length > 1 ? partes.pop()!.toLowerCase() : "";
  const ext = /^[a-z0-9]{1,5}$/.test(bruta) ? bruta : "jpg";
  return `${depositoId}/${pasta}/${agora}.${ext}`;
}
