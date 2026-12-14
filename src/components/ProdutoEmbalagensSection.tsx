import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { ErroEmLinha, useErroEmLinha } from "@/components/ErroEmLinha";
import { formatCurrency } from "@/lib/validators";
import {
  excluirEmbalagem, paraCampo, paraNumero, precoPorUnidade, recarregarOpcoes, salvarEmbalagem, useOpcoesAdmin,
  type EmbalagemLinha,
} from "@/lib/opcoes-admin";

type Form = { nome: string; unidades: string; preco: string; preco_loja: string; ativo: boolean };
const vazio: Form = { nome: "", unidades: "", preco: "", preco_loja: "", ativo: true };

/** "cada unidade sai R$ X", ou nada enquanto o preço ou as unidades não estão completos. */
function textoPorUnidade(preco: string | number, unidades: string | number): string | null {
  const p = paraNumero(typeof preco === "number" ? preco : String(preco));
  const u = paraNumero(typeof unidades === "number" ? unidades : String(unidades));
  if (p === null || u === null || Number.isNaN(p) || Number.isNaN(u) || p <= 0 || u < 1) return null;
  return `cada unidade sai ${formatCurrency(precoPorUnidade(p, u))}`;
}

/**
 * Seção "Embalagens" do formulário do produto (só gerente): caixa, engradado, fardo. Nome,
 * unidades, preço, preço da loja e ativo. Grava na hora, pela RLS do gerente.
 */
export function ProdutoEmbalagensSection({ produtoId, depositoId }: { produtoId: string; depositoId: string }) {
  const qc = useQueryClient();
  const consulta = useOpcoesAdmin(depositoId);
  const { erro, setErro, falhou } = useErroEmLinha();
  const [ocupado, setOcupado] = useState(false);
  const [editando, setEditando] = useState<EmbalagemLinha | "nova" | null>(null);
  const [form, setForm] = useState<Form>(vazio);

  const embalagens = (consulta.data?.embalagens ?? []).filter((e) => e.produto_id === produtoId);
  const proximaOrdem = embalagens.reduce((m, e) => Math.max(m, e.ordem + 1), 0);

  function abrir(e: EmbalagemLinha | "nova") {
    setErro(null);
    setEditando(e);
    setForm(e === "nova" ? vazio : {
      nome: e.nome, unidades: String(e.unidades), preco: paraCampo(e.preco), preco_loja: paraCampo(e.preco_loja), ativo: e.ativo,
    });
  }

  async function executar(fn: () => Promise<unknown>, sucesso: string, fechar = false) {
    setOcupado(true); setErro(null);
    try {
      await fn();
      toast.success(sucesso);
      recarregarOpcoes(qc);
      if (fechar) setEditando(null);
    } catch (e) { falhou(e); } finally { setOcupado(false); }
  }

  function salvar() {
    const atual = editando === "nova" ? null : editando;
    void executar(() => salvarEmbalagem(depositoId, produtoId, { ...form, ordem: atual?.ordem ?? proximaOrdem }, atual?.id),
      atual ? "Embalagem atualizada" : "Embalagem criada", true);
  }

  const base = `emb-${produtoId}`;
  const previa = textoPorUnidade(form.preco, form.unidades);

  return (
    <section className="col-span-12 space-y-3 rounded-md border p-3" aria-labelledby={`${base}-titulo`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={`${base}-titulo`} className="text-sm font-semibold">Embalagens</h3>
        {!editando && (
          <Button type="button" variant="outline" className="h-11" onClick={() => abrir("nova")}>
            <Plus className="h-4 w-4 mr-1" /> Nova embalagem
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">Caixa, engradado ou fardo, com preço próprio. Tira as unidades do estoque do produto. Grava na hora.</p>
      {consulta.isLoading && <p className="text-sm text-muted-foreground">Carregando...</p>}
      {consulta.isError && (
        <div className="flex flex-wrap items-center gap-2">
          <ErroEmLinha erro={(consulta.error as Error).message} />
          <Button type="button" variant="outline" className="h-11" onClick={() => void consulta.refetch()}>Tentar de novo</Button>
        </div>
      )}
      {consulta.data && embalagens.length === 0 && !editando && <p className="text-sm text-muted-foreground">Nenhuma embalagem.</p>}
      <ul className="divide-y">
        {embalagens.map((e) => (
          <li key={e.id} className="flex flex-wrap items-center gap-2 py-2">
            <div className="min-w-0 flex-1">
              <p className={`font-medium ${e.ativo ? "" : "text-muted-foreground"}`}>
                {e.nome} <span className="text-xs font-normal text-muted-foreground">({e.unidades} un)</span>
              </p>
              <p className="text-xs text-muted-foreground">
                {formatCurrency(e.preco)}{e.preco_loja != null ? ` · loja ${formatCurrency(e.preco_loja)}` : ""} · {textoPorUnidade(e.preco, e.unidades)}
              </p>
            </div>
            {!e.ativo && <Badge variant="secondary">Inativa</Badge>}
            <label className="flex min-h-11 items-center gap-2 text-sm cursor-pointer">
              <Switch checked={e.ativo} disabled={ocupado} aria-label={`${e.nome} ativa`}
                      onCheckedChange={(ativo) => void executar(() => salvarEmbalagem(depositoId, produtoId, { ...e, ativo }, e.id),
                        ativo ? "Embalagem ativada" : "Embalagem desativada")} />
              Ativa
            </label>
            <Button type="button" size="icon" variant="ghost" className="h-11 w-11" aria-label={`Editar ${e.nome}`} disabled={ocupado}
                    onClick={() => abrir(e)}><Pencil className="h-4 w-4" /></Button>
            <Button type="button" size="icon" variant="ghost" className="h-11 w-11" aria-label={`Excluir ${e.nome}`} disabled={ocupado}
                    onClick={() => {
                      if (!confirm(`Excluir a embalagem ${e.nome}? As vendas já feitas não mudam. Para só esconder, desligue "Ativa".`)) return;
                      void executar(() => excluirEmbalagem(depositoId, e.id), "Embalagem excluída");
                    }}><Trash2 className="h-4 w-4 text-destructive" /></Button>
          </li>
        ))}
      </ul>

      {editando && (
        <div className="space-y-3 rounded-md border bg-muted/30 p-3">
          <div className="grid gap-3 md:grid-cols-4">
            <div className="space-y-1 md:col-span-2">
              <Label htmlFor={`${base}-nome`}>Nome *</Label>
              <Input id={`${base}-nome`} className="h-11" value={form.nome} placeholder="Engradado 24"
                     onChange={(ev) => setForm({ ...form, nome: ev.target.value })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`${base}-unidades`}>Unidades *</Label>
              <Input id={`${base}-unidades`} className="h-11" inputMode="numeric" value={form.unidades} placeholder="24"
                     onChange={(ev) => setForm({ ...form, unidades: ev.target.value.replace(/\D/g, "") })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`${base}-preco`}>Preço *</Label>
              <Input id={`${base}-preco`} className="h-11" inputMode="decimal" value={form.preco} placeholder="0,00"
                     onChange={(ev) => setForm({ ...form, preco: ev.target.value })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`${base}-preco-loja`}>Preço da loja</Label>
              <Input id={`${base}-preco-loja`} className="h-11" inputMode="decimal" value={form.preco_loja} placeholder="Igual ao preço"
                     onChange={(ev) => setForm({ ...form, preco_loja: ev.target.value })} />
            </div>
            <label className="flex min-h-11 items-center gap-2 self-end text-sm cursor-pointer">
              <Switch checked={form.ativo} onCheckedChange={(ativo) => setForm({ ...form, ativo })} /> Ativa
            </label>
          </div>
          {previa && <p className="text-sm text-muted-foreground" aria-live="polite">{previa}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" className="h-11" onClick={() => { setEditando(null); setErro(null); }}>Cancelar</Button>
            <Button type="button" className="h-11" disabled={ocupado} onClick={salvar}>{ocupado ? "Salvando..." : "Salvar embalagem"}</Button>
          </div>
        </div>
      )}
      <ErroEmLinha erro={erro} />
    </section>
  );
}
