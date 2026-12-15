import { supabase } from "@/integrations/supabase/client";
import { MSG_SEM_PERMISSAO } from "./acesso.shared";

/** O que a tela de categorias grava (imprime_cozinha é da 0066, Bloco 3). */
export interface CategoriaPayload {
  nome: string; prefixo: number; imagem_url: string | null;
  mostrar_cardapio: boolean; mostrar_app: boolean; imprime_cozinha: boolean;
}

// TODO(tipos do Lovable): imprime_cozinha (0066) entra nos tipos gerados na regeneração; até lá,
// só a forma mínima da tabela, sem `any`.
type Resposta = { data: unknown; error: { message: string } | null };
interface Consulta extends PromiseLike<Resposta> {
  eq: (coluna: string, valor: string) => Consulta;
  select: (colunas: string) => Consulta;
}
const categorias = () => (supabase as unknown as {
  from: (t: "categorias") => { update: (v: CategoriaPayload) => Consulta; insert: (v: CategoriaPayload) => Consulta };
}).from("categorias");

/**
 * Cria ou atualiza a categoria e exige a linha de volta: sem ela, a RLS não deixou gravar (sem
 * erro), e a tela não pode dizer que "Vai para a cozinha" foi salvo.
 */
export async function gravarCategoria(payload: CategoriaPayload, editId: string | null): Promise<void> {
  const { data, error } = editId
    ? await categorias().update(payload).eq("id", editId).select("id")
    : await categorias().insert(payload).select("id");
  if (error) throw new Error(error.message);
  if (!Array.isArray(data) || data.length === 0) throw new Error(MSG_SEM_PERMISSAO);
}

// TODO(tipos do Lovable): categoria_mover (0073) entra nos tipos gerados na regeneração.
type RpcMover = {
  rpc: (fn: "categoria_mover", args: { _categoria_id: string; _subir: boolean }) =>
    PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

/**
 * Sobe ou desce a categoria uma posição (troca com a vizinha), numa transação do banco
 * (categoria_mover, 0073: só gerente/admin da loja ativa). false = já estava na ponta.
 */
export async function moverCategoriaNoBanco(id: string, subir: boolean): Promise<boolean> {
  const { data, error } = await (supabase as unknown as RpcMover).rpc("categoria_mover", { _categoria_id: id, _subir: subir });
  if (error) throw new Error(error.message);
  return data === true;
}
