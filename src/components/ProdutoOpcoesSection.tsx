import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Plus, Unlink } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ErroEmLinha, useErroEmLinha } from "@/components/ErroEmLinha";
import {
  ajustarLigacao, dependentesDoGrupo, desligarGrupo, ligarGrupo, opcoesDaCondicao, recarregarOpcoes, reordenar, salvarOrdemDosGrupos, useOpcoesAdmin,
} from "@/lib/opcoes-admin";

/**
 * Seção "Grupos de opções" do formulário do produto (só gerente): ligar, ordenar, desligar e
 * "só aparece se…". Grava na hora, pela RLS do gerente; não depende do "Salvar" do produto.
 */
export function ProdutoOpcoesSection({ produtoId, depositoId }: { produtoId: string; depositoId: string }) {
  const qc = useQueryClient();
  const consulta = useOpcoesAdmin(depositoId);
  const { erro, setErro, falhou } = useErroEmLinha();
  const [ocupado, setOcupado] = useState(false);
  const [novoGrupo, setNovoGrupo] = useState("");

  const dados = consulta.data;
  const ligados = (dados?.vinculos ?? []).filter((v) => v.produto_id === produtoId).sort((a, b) => a.ordem - b.ordem);
  const nomeDo = new Map((dados?.grupos ?? []).map((g) => [g.id, g]));
  const livres = (dados?.grupos ?? []).filter((g) => !ligados.some((v) => v.grupo_id === g.id));

  async function executar(fn: () => Promise<void>, sucesso: string) {
    setOcupado(true); setErro(null);
    // Recarrega também na falha: uma ordem gravada pela metade (ou o que outro aparelho mudou) aparece.
    try { await fn(); toast.success(sucesso); } catch (e) { falhou(e); } finally { recarregarOpcoes(qc); setOcupado(false); }
  }

  function desligar(grupoId: string) {
    if (!dados) return;
    const dependentes = dependentesDoGrupo({ produtoId, grupoId, vinculos: dados.vinculos, opcoes: dados.opcoes });
    if (dependentes.length > 0) {
      const nomes = dependentes.map((id) => nomeDo.get(id)?.nome ?? "outro grupo").join(", ");
      falhou(new Error(`Antes, mude o "só aparece se…" de ${nomes}, que depende deste grupo.`));
      return;
    }
    void executar(() => desligarGrupo(depositoId, produtoId, grupoId), "Grupo desligado do produto");
  }

  function mover(grupoId: string, direcao: -1 | 1) {
    const mudancas = reordenar(ligados.map((v) => ({ id: v.grupo_id, ordem: v.ordem })), grupoId, direcao);
    void executar(() => salvarOrdemDosGrupos(depositoId, produtoId, mudancas), "Ordem salva");
  }

  return (
    <section className="col-span-12 space-y-3 rounded-md border p-3" aria-labelledby={`grupos-opcoes-${produtoId}`}>
      <h3 id={`grupos-opcoes-${produtoId}`} className="text-sm font-semibold">Grupos de opções</h3>
      <p className="text-xs text-muted-foreground">Os grupos são montados em "Opções do cardápio". Aqui grava na hora, sem o "Salvar" do produto.</p>
      {consulta.isLoading && <p className="text-sm text-muted-foreground">Carregando...</p>}
      {consulta.isError && (
        <div className="flex flex-wrap items-center gap-2">
          <ErroEmLinha erro={(consulta.error as Error).message} />
          <Button type="button" variant="outline" className="h-11" onClick={() => void consulta.refetch()}>Tentar de novo</Button>
        </div>
      )}
      {dados && ligados.length === 0 && <p className="text-sm text-muted-foreground">Nenhum grupo ligado. O produto entra com um toque.</p>}
      {dados && (
        <ul className="space-y-2">
          {ligados.map((v, i) => {
            const g = nomeDo.get(v.grupo_id);
            const condicoes = opcoesDaCondicao({ produtoId, grupoId: v.grupo_id, vinculos: dados.vinculos, grupos: dados.grupos, opcoes: dados.opcoes });
            const idCond = `cond-${produtoId}-${v.grupo_id}`;
            return (
              <li key={v.grupo_id} className="rounded-md border p-2 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="flex-1 font-medium">{g?.nome ?? "Grupo"}</span>
                  {g?.tipo === "sabores" && <Badge variant="outline">Sabores</Badge>}
                  {g && !g.ativo && <Badge variant="secondary">Pausado</Badge>}
                  <Button type="button" size="icon" variant="ghost" className="h-11 w-11" aria-label={`Subir ${g?.nome ?? "grupo"}`}
                          disabled={ocupado || i === 0} onClick={() => mover(v.grupo_id, -1)}><ArrowUp className="h-4 w-4" /></Button>
                  <Button type="button" size="icon" variant="ghost" className="h-11 w-11" aria-label={`Descer ${g?.nome ?? "grupo"}`}
                          disabled={ocupado || i === ligados.length - 1} onClick={() => mover(v.grupo_id, 1)}><ArrowDown className="h-4 w-4" /></Button>
                  <Button type="button" variant="outline" className="h-11" disabled={ocupado} onClick={() => desligar(v.grupo_id)}>
                    <Unlink className="h-4 w-4 mr-1" /> Desligar
                  </Button>
                </div>
                <div className="space-y-1">
                  <Label htmlFor={idCond} className="text-xs">Só aparece se…</Label>
                  <Select value={v.depende_opcao_id ?? "__sempre"} disabled={ocupado}
                          onValueChange={(valor) => void executar(
                            () => ajustarLigacao(depositoId, produtoId, v.grupo_id, { depende_opcao_id: valor === "__sempre" ? null : valor }),
                            "Condição salva")}>
                    <SelectTrigger id={idCond} className="h-11"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__sempre">Sempre aparece</SelectItem>
                      {condicoes.map((c) => <SelectItem key={c.id} value={c.id}>{c.rotulo}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {dados && (
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-48 flex-1 space-y-1">
            <Label htmlFor={`ligar-grupo-${produtoId}`} className="text-xs">Ligar grupo</Label>
            <Select value={novoGrupo} onValueChange={setNovoGrupo} disabled={livres.length === 0}>
              <SelectTrigger id={`ligar-grupo-${produtoId}`} className="h-11">
                <SelectValue placeholder={livres.length === 0 ? "Nenhum grupo livre" : "Escolha um grupo"} />
              </SelectTrigger>
              <SelectContent>
                {livres.map((g) => <SelectItem key={g.id} value={g.id}>{g.nome}{g.ativo ? "" : " (pausado)"}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <Button type="button" className="h-11" disabled={ocupado || !novoGrupo}
                  onClick={() => {
                    const ordem = ligados.reduce((m, v) => Math.max(m, v.ordem + 1), 0);
                    const grupoId = novoGrupo;
                    void executar(async () => { await ligarGrupo(depositoId, produtoId, grupoId, ordem); setNovoGrupo(""); }, "Grupo ligado");
                  }}>
            <Plus className="h-4 w-4 mr-1" /> Ligar
          </Button>
        </div>
      )}
      <ErroEmLinha erro={erro} />
    </section>
  );
}
