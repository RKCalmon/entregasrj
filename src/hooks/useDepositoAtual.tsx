import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useEffect, useSyncExternalStore } from "react";
import { sincronizarDepositosCliente } from "@/lib/depositos.functions";
import type { Endereco } from "@/lib/distancia-entrega";
import { buscarEmpresaPublica, type EmpresaPublica } from "@/lib/empresa-publica";
import {
  subscribeDeposito,
  getDepositoSelecionado,
  setDepositoSelecionado as setSelecionadoGlobal,
} from "@/hooks/depositoStore";

export { limparDepositoSelecionado } from "@/hooks/depositoStore";

export interface DepositoInfo {
  id: string;
  nome: string;
  slug: string;
  ativo: boolean;
  logo_url?: string | null;
  endereco?: Endereco | null;
}

let persistidoGlobal: string | null = null;

export function useDepositoAtual() {
  const { user, isEntregador } = useAuth();
  const qc = useQueryClient();
  const selecionado = useSyncExternalStore(subscribeDeposito, getDepositoSelecionado, () => null);
  const sincronizar = useServerFn(sincronizarDepositosCliente);

  const { data: depositos = [], isLoading } = useQuery({
    queryKey: ["meus_depositos", user?.id],
    enabled: !!user?.id,
    staleTime: 30_000,
    queryFn: async () => {
      // Cliente em mais de um estabelecimento: garante o vínculo de cada cadastro dele
      // antes de listar, para que a lista venha completa já na primeira entrada.
      try {
        await sincronizar({});
        // Um cadastro recém-ligado muda o nível (cliente) nesta loja: confere de novo.
        void qc.invalidateQueries({ queryKey: ["auth-nivel", user!.id] });
      } catch {
        // Sem CPF no perfil ou sem vínculo de cliente: segue com os vínculos atuais.
      }

      const { data } = await supabase
        .from("usuario_depositos")
        .select("deposito_id, depositos(id, nome, slug, ativo)")
        .eq("user_id", user!.id);
      const lista = (data ?? [])
        .map((r: any) => r.depositos)
        .filter((d: any) => d && d.ativo) as DepositoInfo[];

      if (!lista.length) return lista;

      // Nome fantasia + logomarca + endereço vêm da configuração PÚBLICA de cada estabelecimento
      // (empresa_config_publica): cliente e entregador não leem empresa_config, e a equipe só
      // lê a da loja ativa. Sem a configuração, fica o nome da loja (só aparência).
      const configs = await Promise.all(lista.map((d) => buscarEmpresaPublica(d.id).catch(() => null)));

      return lista.map((d, i) => {
        const cfg: EmpresaPublica | null = configs[i];
        return {
          ...d,
          nome: (cfg?.nome?.trim() || d.nome) as string,
          logo_url: cfg?.logo_url ?? null,
          endereco: cfg
            ? {
                cep: cfg.cep ?? null,
                logradouro: cfg.logradouro ?? null,
                numero: cfg.numero ?? null,
                bairro: cfg.bairro ?? null,
                cidade: cfg.cidade ?? null,
                uf: cfg.uf ?? null,
              }
            : null,
        };
      });
    },
  });


  /**
   * Persiste o estabelecimento ativo no perfil — é ele que o RLS usa para isolar os dados.
   * Depois de gravar, revalida as consultas para que os dados apareçam
   * imediatamente, sem precisar atualizar a página.
   */
  async function persistir(id: string) {
    if (!user?.id) return;
    // Grava uma única vez por sessão da página: o hook é usado em várias telas ao mesmo
    // tempo, e regravar o mesmo valor recarregava todas as consultas sem necessidade.
    const chave = `${user.id}:${id}`;
    if (persistidoGlobal === chave) return;
    persistidoGlobal = chave;
    await supabase.from("profiles").update({ deposito_ativo_id: id } as any).eq("id", user.id);
    await qc.invalidateQueries();
  }

  useEffect(() => {
    if (!depositos.length) return;
    const valido = selecionado && depositos.some((d) => d.id === selecionado);
    // Só escolhe automaticamente quando o usuário pertence a um único estabelecimento.
    // O entregador não fica vinculado a um estabelecimento: só escolhe ao fazer pedido.
    if (!valido && depositos.length === 1) {
      const first = depositos[0].id;
      setSelecionadoGlobal(first);
      persistir(first);
    } else if (valido) {
      persistir(selecionado!);
    } else if (selecionado) {
      setSelecionadoGlobal(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-sdeps
  }, [depositos, selecionado, user?.id, isEntregador]);

  async function trocar(id: string) {
    setSelecionadoGlobal(id);
    persistidoGlobal = null;
    await persistir(id);
    await qc.invalidateQueries();
  }

  const atual =
    depositos.find((d) => d.id === selecionado) ??
    (depositos.length === 1 ? depositos[0] ?? null : null);

  return {
    depositoId: (atual?.id as string | undefined) ?? null,
    deposito: atual,
    depositos,
    trocar,
    isLoading,
    precisaSelecionar: !isLoading && depositos.length > 1 && !atual && !isEntregador,
  };
}
