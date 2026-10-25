import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { cadastroClienteSchema } from "./cliente-cadastro.shared";

export const salvarMeuCadastro = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(cadastroClienteSchema)
  .handler(async ({ data, context }) => {
    const { data: alterado, error } = await context.supabase.rpc("atualizar_meu_cadastro", { _dados: data });
    if (error) throw new Error(error.message);
    return { alterado: !!alterado };
  });