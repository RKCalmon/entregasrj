import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Pause, Pencil, Play, Plus, ShieldAlert, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/PageHeader";
import { ErroEmLinha, useErroEmLinha } from "@/components/ErroEmLinha";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/hooks/useAuth";
import { useDepositoAtual } from "@/hooks/useDepositoAtual";
import { nivelAtende } from "@/lib/acesso.shared";
import { formatCurrency } from "@/lib/validators";
import {
  avisoExcluirGrupo, avisoPausar, dependentesDasOpcoes, excluirGrupo, excluirOpcao, gradeDosPrecos, grupoDaCondicao, paraCampo, pausarOpcao, precosPorOpcao, recarregarOpcoes,
  reordenar, salvarGrupo, salvarOpcao, salvarOrdem, salvarPrecos, useOpcoesAdmin, useProdutosDaLoja,
  type DadosOpcoesAdmin, type GrupoLinha, type OpcaoLinha, type ProdutoDaLoja,
} from "@/lib/opcoes-admin";

export const Route = createFileRoute("/_authenticated/opcoes")({
  head: () => ({ meta: [
    { title: "Opções do cardápio — Entregas.net.br" },
    { name: "description", content: "Grupos de opções, acréscimos e preços por tamanho dos produtos do estabelecimento." },
  ] }),
  component: OpcoesPage,
});

function OpcoesPage() {
  const { loading, nivel, isMaster } = useAuth();
  const navigate = useNavigate();
  const { depositoId } = useDepositoAtual();
  const gerente = nivelAtende(nivel, "gerente", isMaster);
  const consulta = useOpcoesAdmin(gerente ? depositoId : null);
  const produtos = useProdutosDaLoja(gerente ? depositoId : null);
  const [selecionado, setSelecionado] = useState<string | "novo" | null>(null);

  if (loading) return null;
  if (!gerente) {
    return (
      <div className="max-w-xl mx-auto mt-16">
        <Card>
          <CardContent className="py-12 text-center space-y-3">
            <ShieldAlert className="h-10 w-10 mx-auto text-destructive" />
            <h2 className="text-lg font-semibold">Acesso restrito</h2>
            <p className="text-sm text-muted-foreground">Esta área é exclusiva do gerente e do diretor da loja.</p>
            <Button variant="outline" className="h-11" onClick={() => navigate({ to: "/" })}>Voltar ao painel</Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const dados = consulta.data;
  const grupo = selecionado && selecionado !== "novo" ? dados?.grupos.find((g) => g.id === selecionado) ?? null : null;

  return (
    <div>
      <PageHeader
        title="Opções do cardápio"
        description="Monte os grupos de escolhas (massa, acompanhamentos, tamanho, sabores, combo). Depois ligue cada grupo ao produto, no cadastro de Produtos."
        actions={<Button className="h-11" onClick={() => setSelecionado("novo")}><Plus className="h-4 w-4 mr-1" /> Novo grupo</Button>}
      />

      {consulta.isError && (
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <ErroEmLinha erro={(consulta.error as Error).message} />
          <Button variant="outline" className="h-11" onClick={() => void consulta.refetch()}>Tentar de novo</Button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-[280px_minmax(0,1fr)]">
        <Card>
          <CardHeader><CardTitle className="text-base">Grupos</CardTitle></CardHeader>
          <CardContent className="space-y-1">
            {consulta.isLoading && <p className="text-sm text-muted-foreground">Carregando...</p>}
            {dados && dados.grupos.length === 0 && <p className="text-sm text-muted-foreground">Nenhum grupo. Toque em "Novo grupo".</p>}
            {dados?.grupos.map((g) => (
              <Button key={g.id} variant={selecionado === g.id ? "secondary" : "ghost"}
                className="min-h-11 h-auto w-full justify-start gap-2 whitespace-normal text-left"
                aria-pressed={selecionado === g.id} onClick={() => setSelecionado(g.id)}>
                <span className="flex-1">{g.nome}</span>
                {g.tipo === "sabores" && <Badge variant="outline">Sabores</Badge>}
                {!g.ativo && <Badge variant="secondary">Pausado</Badge>}
              </Button>
            ))}
          </CardContent>
        </Card>

        <div className="space-y-4">
          {!selecionado && <p className="text-sm text-muted-foreground">Escolha um grupo na lista ou crie um novo.</p>}
          {selecionado === "novo" && depositoId && (
            <GrupoForm key="novo" depositoId={depositoId} grupo={null} dados={dados} produtos={produtos.data ?? []} onSalvo={(id) => setSelecionado(id)}
                       onExcluido={() => setSelecionado(null)} />
          )}
          {grupo && depositoId && dados && (
            <>
              <GrupoForm key={grupo.id} depositoId={depositoId} grupo={grupo} dados={dados} produtos={produtos.data ?? []} onSalvo={() => undefined}
                         onExcluido={() => setSelecionado(null)} />
              <OpcoesDoGrupo depositoId={depositoId} grupo={grupo} dados={dados} produtos={produtos.data ?? []} />
              <PrecosConforme key={`precos-${grupo.id}`} depositoId={depositoId} grupo={grupo} dados={dados} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------

function GrupoForm({ depositoId, grupo, dados, produtos, onSalvo, onExcluido }: {
  depositoId: string; grupo: GrupoLinha | null; dados: DadosOpcoesAdmin | undefined; produtos: ProdutoDaLoja[];
  onSalvo: (id: string) => void; onExcluido: () => void;
}) {
  const qc = useQueryClient();
  const { erro, setErro, falhou } = useErroEmLinha();
  const [salvando, setSalvando] = useState(false);
  const [form, setForm] = useState({
    nome: grupo?.nome ?? "", instrucao: grupo?.instrucao ?? "", tipo: grupo?.tipo ?? "comum",
    minimo: String(grupo?.minimo ?? 0), maximo: String(grupo?.maximo ?? 1),
    permite_repetir: grupo?.permite_repetir ?? false, ativo: grupo?.ativo ?? true,
  });
  const sabores = form.tipo === "sabores";
  // Grupos (de qualquer produto) que só aparecem com uma opção deste grupo.
  const dependentes = grupo && dados
    ? dependentesDasOpcoes(dados.opcoes.filter((o) => o.grupo_id === grupo.id).map((o) => o.id), dados, produtos)
    : [];

  async function salvar() {
    if (grupo?.ativo && !form.ativo) {
      const aviso = avisoPausar("o grupo", grupo.nome, dependentes);
      if (aviso && !confirm(aviso)) return;
    }
    setSalvando(true); setErro(null);
    try {
      const id = await salvarGrupo(depositoId, { ...form, permite_repetir: sabores ? false : form.permite_repetir }, grupo?.id);
      toast.success(grupo ? "Grupo atualizado" : "Grupo criado");
      recarregarOpcoes(qc);
      onSalvo(id);
    } catch (e) { falhou(e); } finally { setSalvando(false); }
  }

  async function excluir() {
    if (!grupo) return;
    if (!confirm(avisoExcluirGrupo(grupo.nome, dependentes))) return;
    setSalvando(true); setErro(null);
    try {
      await excluirGrupo(depositoId, grupo.id);
      toast.success("Grupo excluído");
      recarregarOpcoes(qc);
      onExcluido();
    } catch (e) { falhou(e); } finally { setSalvando(false); }
  }

  const id = grupo?.id ?? "novo";
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">{grupo ? `Grupo: ${grupo.nome}` : "Novo grupo"}</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor={`grupo-nome-${id}`}>Nome *</Label>
            <Input id={`grupo-nome-${id}`} className="h-11" value={form.nome} placeholder="Acompanhamentos"
                   onChange={(e) => setForm({ ...form, nome: e.target.value })} />
          </div>
          <div className="space-y-2">
            <Label htmlFor={`grupo-instrucao-${id}`}>Instrução (opcional)</Label>
            <Input id={`grupo-instrucao-${id}`} className="h-11" value={form.instrucao} placeholder="Escolha até 6"
                   onChange={(e) => setForm({ ...form, instrucao: e.target.value })} />
          </div>
          <div className="space-y-2">
            <Label htmlFor={`grupo-tipo-${id}`}>Tipo</Label>
            <Select value={form.tipo} onValueChange={(v) => setForm({ ...form, tipo: v as "comum" | "sabores" })}>
              <SelectTrigger id={`grupo-tipo-${id}`} className="h-11"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="comum">Comum</SelectItem>
                <SelectItem value="sabores">Sabores (pizza meio a meio)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor={`grupo-minimo-${id}`}>Mínimo</Label>
              <Input id={`grupo-minimo-${id}`} className="h-11" inputMode="numeric" value={form.minimo}
                     onChange={(e) => setForm({ ...form, minimo: e.target.value.replace(/\D/g, "") })} />
            </div>
            <div className="space-y-2">
              <Label htmlFor={`grupo-maximo-${id}`}>Máximo</Label>
              <Input id={`grupo-maximo-${id}`} className="h-11" inputMode="numeric" value={form.maximo}
                     onChange={(e) => setForm({ ...form, maximo: e.target.value.replace(/\D/g, "") })} />
            </div>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">Mínimo 0 deixa o grupo opcional. O máximo conta as quantidades.</p>
        <div className="flex flex-wrap gap-6">
          <label className="flex min-h-11 items-center gap-2 text-sm cursor-pointer">
            <Switch checked={!sabores && form.permite_repetir} disabled={sabores}
                    onCheckedChange={(v) => setForm({ ...form, permite_repetir: v })} />
            Pode repetir a mesma opção{sabores ? " (sabores não repetem)" : ""}
          </label>
          <label className="flex min-h-11 items-center gap-2 text-sm cursor-pointer">
            <Switch checked={form.ativo} onCheckedChange={(v) => setForm({ ...form, ativo: v })} />
            Ativo
          </label>
        </div>
        <ErroEmLinha erro={erro} />
        <div className="flex flex-wrap justify-end gap-2">
          {grupo && (
            <Button variant="outline" className="h-11" disabled={salvando} onClick={() => void excluir()}>
              <Trash2 className="h-4 w-4 mr-1 text-destructive" /> Excluir grupo
            </Button>
          )}
          <Button className="h-11" disabled={salvando} onClick={() => void salvar()}>{salvando ? "Salvando..." : "Salvar grupo"}</Button>
        </div>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------

type ProdutoMini = ProdutoDaLoja;

function OpcoesDoGrupo({ depositoId, grupo, dados, produtos }: {
  depositoId: string; grupo: GrupoLinha; dados: DadosOpcoesAdmin; produtos: ProdutoMini[];
}) {
  const qc = useQueryClient();
  const { erro, setErro, falhou } = useErroEmLinha();
  const [ocupado, setOcupado] = useState(false);
  const [editando, setEditando] = useState<OpcaoLinha | "nova" | null>(null);
  const opcoes = dados.opcoes.filter((o) => o.grupo_id === grupo.id);
  const nomeProduto = new Map(produtos.map((p) => [p.id, p.descricao]));

  async function executar(fn: () => Promise<void>, sucesso: string) {
    setOcupado(true); setErro(null);
    // Recarrega também na falha: uma ordem gravada pela metade (ou o que outro aparelho mudou) aparece.
    try { await fn(); toast.success(sucesso); } catch (e) { falhou(e); } finally { recarregarOpcoes(qc); setOcupado(false); }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
        <CardTitle className="text-base">Opções</CardTitle>
        <Button variant="outline" className="h-11" onClick={() => setEditando("nova")}><Plus className="h-4 w-4 mr-1" /> Nova opção</Button>
      </CardHeader>
      <CardContent className="space-y-2">
        {opcoes.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma opção neste grupo.</p>}
        <ul className="divide-y">
          {opcoes.map((o, i) => (
            <li key={o.id} className="flex flex-wrap items-center gap-2 py-2">
              <div className="min-w-0 flex-1">
                <p className={`font-medium ${o.ativo ? "" : "text-muted-foreground line-through"}`}>{o.nome}</p>
                <p className="text-xs text-muted-foreground">
                  {o.acrescimo > 0 ? `+ ${formatCurrency(o.acrescimo)}` : "Sem acréscimo"}
                  {o.produto_id ? ` · baixa 1 ${nomeProduto.get(o.produto_id) ?? "produto"}` : ""}
                  {o.ativo ? "" : " · pausada"}
                </p>
              </div>
              <div className="flex flex-wrap gap-1">
                <Button size="icon" variant="ghost" className="h-11 w-11" aria-label={`Subir ${o.nome}`} disabled={ocupado || i === 0}
                        onClick={() => void executar(() => salvarOrdem(depositoId, "opcoes", reordenar(opcoes, o.id, -1)), "Ordem salva")}>
                  <ArrowUp className="h-4 w-4" />
                </Button>
                <Button size="icon" variant="ghost" className="h-11 w-11" aria-label={`Descer ${o.nome}`} disabled={ocupado || i === opcoes.length - 1}
                        onClick={() => void executar(() => salvarOrdem(depositoId, "opcoes", reordenar(opcoes, o.id, 1)), "Ordem salva")}>
                  <ArrowDown className="h-4 w-4" />
                </Button>
                <Button size="icon" variant="ghost" className="h-11 w-11" aria-label={o.ativo ? `Pausar ${o.nome}` : `Retomar ${o.nome}`}
                        title={o.ativo ? "Pausar (acabou)" : "Retomar"} disabled={ocupado}
                        onClick={() => {
                          const aviso = o.ativo ? avisoPausar("a opção", o.nome, dependentesDasOpcoes([o.id], dados, produtos)) : null;
                          if (aviso && !confirm(aviso)) return;
                          void executar(() => pausarOpcao(depositoId, o.id, !o.ativo), o.ativo ? "Opção pausada" : "Opção retomada");
                        }}>
                  {o.ativo ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                </Button>
                <Button size="icon" variant="ghost" className="h-11 w-11" aria-label={`Editar ${o.nome}`} disabled={ocupado} onClick={() => setEditando(o)}>
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button size="icon" variant="ghost" className="h-11 w-11" aria-label={`Excluir ${o.nome}`} disabled={ocupado}
                        onClick={() => {
                          const deps = dependentesDasOpcoes([o.id], dados, produtos);
                          if (!confirm(`Excluir a opção ${o.nome}? Os preços dela saem juntos.`
                            + (deps.length ? ` Os grupos que só aparecem com ela também saem dos produtos: ${deps.join(", ")}.` : "")
                            + " Para só esconder, pause.")) return;
                          void executar(() => excluirOpcao(depositoId, o.id), "Opção excluída");
                        }}>
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
        <ErroEmLinha erro={erro} />
      </CardContent>
      {editando && (
        <OpcaoDialog depositoId={depositoId} grupoId={grupo.id} opcao={editando === "nova" ? null : editando}
                     proximaOrdem={opcoes.reduce((m, o) => Math.max(m, o.ordem + 1), 0)}
                     produtos={produtos} onFechar={() => setEditando(null)} />
      )}
    </Card>
  );
}

function OpcaoDialog({ depositoId, grupoId, opcao, proximaOrdem, produtos, onFechar }: {
  depositoId: string; grupoId: string; opcao: OpcaoLinha | null; proximaOrdem: number; produtos: ProdutoMini[]; onFechar: () => void;
}) {
  const qc = useQueryClient();
  const { erro, setErro, falhou } = useErroEmLinha();
  const [salvando, setSalvando] = useState(false);
  const [form, setForm] = useState({
    nome: opcao?.nome ?? "", acrescimo: paraCampo(opcao?.acrescimo ?? 0), produto_id: opcao?.produto_id ?? "",
    ativo: opcao?.ativo ?? true,
  });
  const ligaveis = produtos.filter((p) => p.ativo || p.id === form.produto_id);

  async function salvar() {
    setSalvando(true); setErro(null);
    try {
      await salvarOpcao(depositoId, grupoId, { ...form, ordem: opcao?.ordem ?? proximaOrdem }, opcao?.id);
      toast.success(opcao ? "Opção atualizada" : "Opção criada");
      recarregarOpcoes(qc);
      onFechar();
    } catch (e) { falhou(e); } finally { setSalvando(false); }
  }

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onFechar(); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>{opcao ? "Editar opção" : "Nova opção"}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-2">
            <Label htmlFor="opcao-nome">Nome *</Label>
            <Input id="opcao-nome" className="h-11" value={form.nome} placeholder="Camarão" autoFocus
                   onChange={(e) => setForm({ ...form, nome: e.target.value })} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="opcao-acrescimo">Acréscimo (R$)</Label>
            <Input id="opcao-acrescimo" className="h-11" inputMode="decimal" value={form.acrescimo} placeholder="0,00"
                   onChange={(e) => setForm({ ...form, acrescimo: e.target.value })} />
            <p className="text-xs text-muted-foreground">Somado ao preço do produto. Para um preço por tamanho, use "Preço muda conforme…".</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="opcao-produto">Ligar a um produto (opcional)</Label>
            <Select value={form.produto_id || "__nenhum"} onValueChange={(v) => setForm({ ...form, produto_id: v === "__nenhum" ? "" : v })}>
              <SelectTrigger id="opcao-produto" className="h-11"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__nenhum">Nenhum</SelectItem>
                {ligaveis.map((p) => (
                  <SelectItem key={p.id} value={p.id}>{p.codigo ? `${p.codigo} — ` : ""}{p.descricao}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">A venda baixa 1 unidade deste produto do estoque a cada vez que a opção é escolhida (a lata do combo).</p>
          </div>
          <label className="flex min-h-11 items-center gap-2 text-sm cursor-pointer">
            <Switch checked={form.ativo} onCheckedChange={(v) => setForm({ ...form, ativo: v })} />
            Ativa (desligue para pausar quando acabar)
          </label>
          <ErroEmLinha erro={erro} />
        </div>
        <DialogFooter>
          <Button variant="outline" className="h-11" onClick={onFechar}>Cancelar</Button>
          <Button className="h-11" disabled={salvando} onClick={() => void salvar()}>{salvando ? "Salvando..." : "Salvar"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------------------------

function PrecosConforme({ depositoId, grupo, dados }: { depositoId: string; grupo: GrupoLinha; dados: DadosOpcoesAdmin }) {
  const qc = useQueryClient();
  const { erro, setErro, falhou } = useErroEmLinha();
  const [salvando, setSalvando] = useState(false);
  const opcoes = dados.opcoes.filter((o) => o.grupo_id === grupo.id);
  const ids = opcoes.map((o) => o.id);
  const existentes = useMemo(
    () => dados.precos.filter((p) => ids.includes(p.opcao_id)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dados.precos, ids.join(",")],
  );
  const assinatura = existentes.map((p) => `${p.opcao_id}:${p.quando_opcao_id}:${p.acrescimo}`).sort().join("|");
  const [condicao, setCondicao] = useState<string>("__nenhum");
  const [grade, setGrade] = useState<Record<string, Record<string, string>>>({});

  // O gravado (ou o que outro aparelho gravou, pelo tempo real) volta para a grade.
  useEffect(() => {
    setCondicao(grupoDaCondicao(existentes, ids, dados.opcoes) ?? "__nenhum");
    setGrade(gradeDosPrecos(existentes, ids));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assinatura]);

  const outros = dados.grupos.filter((g) => g.id !== grupo.id);
  // A condição gravada: trocar para outro grupo apaga os preços atuais ao salvar (um grupo só por opção).
  const condicaoGravada = grupoDaCondicao(existentes, ids, dados.opcoes);
  const trocaApaga = existentes.length > 0 && condicaoGravada !== null && condicao !== condicaoGravada;
  const colunas = condicao === "__nenhum" ? [] : dados.opcoes.filter((o) => o.grupo_id === condicao);

  async function salvar() {
    setSalvando(true); setErro(null);
    try {
      const daCondicao = new Set(colunas.map((c) => c.id));
      const visivel: Record<string, Record<string, string>> = {};
      for (const o of opcoes) {
        visivel[o.id] = Object.fromEntries(Object.entries(grade[o.id] ?? {}).filter(([q]) => daCondicao.has(q)));
      }
      await salvarPrecos(depositoId, existentes, condicao === "__nenhum" ? [] : precosPorOpcao(visivel), dados.opcoes);
      toast.success("Preços salvos");
    } catch (e) { falhou(e); } finally { recarregarOpcoes(qc); setSalvando(false); }
  }

  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Preço muda conforme…</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Use quando o acréscimo depende de outra escolha (a borda custa mais na pizza grande). Célula vazia usa o acréscimo normal da opção.
        </p>
        <div className="max-w-sm space-y-2">
          <Label htmlFor={`precos-grupo-${grupo.id}`}>Outra escolha</Label>
          <Select value={condicao} onValueChange={setCondicao}>
            <SelectTrigger id={`precos-grupo-${grupo.id}`} className="h-11"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="__nenhum">Não muda</SelectItem>
              {outros.map((g) => <SelectItem key={g.id} value={g.id}>{g.nome}</SelectItem>)}
            </SelectContent>
          </Select>
          {trocaApaga && (
            <p role="status" className="text-sm font-medium text-destructive">Trocar a outra escolha apaga os preços atuais ao salvar.</p>
          )}
        </div>
        {colunas.length > 0 && opcoes.length > 0 && (
          <div className="overflow-x-auto">
            <table className="text-sm">
              <thead>
                <tr>
                  <th className="p-2 text-left font-medium">Opção</th>
                  {colunas.map((c) => <th key={c.id} className="p-2 text-left font-medium">{c.nome}</th>)}
                </tr>
              </thead>
              <tbody>
                {opcoes.map((o) => (
                  <tr key={o.id}>
                    <td className="p-2">{o.nome}</td>
                    {colunas.map((c) => (
                      <td key={c.id} className="p-1">
                        <Input className="h-11 w-24" inputMode="decimal" aria-label={`${o.nome} quando ${c.nome}`}
                               placeholder={paraCampo(o.acrescimo)} value={grade[o.id]?.[c.id] ?? ""}
                               onChange={(e) => setGrade((g) => ({ ...g, [o.id]: { ...(g[o.id] ?? {}), [c.id]: e.target.value } }))} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {condicao !== "__nenhum" && colunas.length === 0 && <p className="text-sm text-muted-foreground">Esse grupo ainda não tem opções.</p>}
        <ErroEmLinha erro={erro} />
        <div className="flex justify-end">
          <Button className="h-11" disabled={salvando || opcoes.length === 0} onClick={() => void salvar()}>
            {salvando ? "Salvando..." : "Salvar preços"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
