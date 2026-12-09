import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Eye, Paperclip, Pencil, Plus, Search, Trash2, Check, X, CalendarIcon } from "lucide-react";
import { toast } from "sonner";
import { useDepositoAtual } from "@/hooks/useDepositoAtual";
import { periodoPagamentos } from "@/lib/pagamentos";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/pagamentos")({
  head: () => ({ meta: [{ title: "Gestão financeira — Entregas.net.br" }] }),
  component: PagamentosPage,
});

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataBR = (d: string) => d.split("-").reverse().join("/");
const parseValor = (s: string) => Number(s.replace(/[^\d,.-]/g, "").replace(/\./g, "").replace(",", "."));

type Pagamento = { id: string; descricao: string; valor: number; vencimento: string; pago: boolean; observacoes: string | null; boleto_path: string | null; recibo_path: string | null; recorrente_id: string | null };
type Recorrente = { id: string; nome: string; boleto_path: string | null };

async function enviarArquivo(depositoId: string, file: File) {
  const ext = file.name.split(".").pop() || "bin";
  const path = `${depositoId}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from("pagamentos").upload(path, file);
  if (error) throw new Error("Não foi possível anexar o arquivo.");
  return path;
}
async function abrirArquivo(path: string) {
  const { data, error } = await supabase.storage.from("pagamentos").createSignedUrl(path, 300);
  if (error || !data) return toast.error("Não foi possível abrir o arquivo.");
  window.open(data.signedUrl, "_blank", "noopener");
}

function Anexo({ label, file, onChange }: { label: string; file: File | null; onChange: (f: File | null) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input ref={ref} type="file" className="hidden" accept="image/*,application/pdf" onChange={(e) => onChange(e.target.files?.[0] ?? null)} />
      <Button type="button" variant="outline" className="w-full justify-start" onClick={() => ref.current?.click()}>
        <Paperclip className="h-4 w-4" /> <span className="truncate">{file ? file.name : label}</span>
      </Button>
    </>
  );
}

function PagamentosPage() {
  const qc = useQueryClient();
  const { depositoId } = useDepositoAtual();
  const hoje = new Date();
  const [de, setDe] = useState<Date>(hoje);
  const [ate, setAte] = useState<Date>(hoje);
  const [busca, setBusca] = useState("");
  const [todos, setTodos] = useState(false);
  const [tab, setTab] = useState("pagamentos");

  const periodo = periodoPagamentos(de, ate);
  const trocarDe = (d: Date) => { setDe(d); if (d.getTime() > ate.getTime()) setAte(d); };
  const trocarAte = (d: Date) => { setAte(d); if (d.getTime() < de.getTime()) setDe(d); };
  const { data: pagamentos = [], isLoading } = useQuery({
    queryKey: ["pagamentos", depositoId, todos ? "todos" : periodo],
    enabled: !!depositoId,
    queryFn: async () => {
      let q = supabase.from("pagamentos").select("*").order("vencimento").order("descricao");
      if (!todos) q = q.gte("vencimento", periodo.inicio).lte("vencimento", periodo.fim);
      const { data, error } = await q;
      if (error) throw error;
      return data as Pagamento[];
    },
  });
  const { data: recorrentes = [] } = useQuery({
    queryKey: ["pagamentos_recorrentes", depositoId],
    enabled: !!depositoId,
    queryFn: async () => {
      const { data, error } = await supabase.from("pagamentos_recorrentes").select("*").order("nome");
      if (error) throw error;
      return data as Recorrente[];
    },
  });
  const lista = useMemo(() => {
    const t = busca.trim().toLowerCase();
    return t ? pagamentos.filter((p) => p.descricao.toLowerCase().includes(t) || (p.observacoes ?? "").toLowerCase().includes(t)) : pagamentos;
  }, [pagamentos, busca]);
  const refresh = () => { qc.invalidateQueries({ queryKey: ["pagamentos"] }); qc.invalidateQueries({ queryKey: ["pagamentos_recorrentes"] }); };

  // Formulário de pagamento
  const vazio = { recorrente: "", descricao: "", valor: "", vencimento: "", observacoes: "" };
  const [open, setOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState(vazio);
  const [boleto, setBoleto] = useState<File | null>(null);
  const [recibo, setRecibo] = useState<File | null>(null);
  const [salvando, setSalvando] = useState(false);

  function novo() { setEditId(null); setForm(vazio); setBoleto(null); setRecibo(null); setOpen(true); }
  function editar(p: Pagamento) {
    setEditId(p.id); setBoleto(null); setRecibo(null);
    setForm({ recorrente: p.recorrente_id ?? "", descricao: p.descricao, valor: String(p.valor).replace(".", ","), vencimento: p.vencimento, observacoes: p.observacoes ?? "" });
    setOpen(true);
  }
  async function salvar() {
    const valor = parseValor(form.valor);
    if (!form.descricao.trim() || !(valor > 0) || !form.vencimento) return toast.error("Preencha descrição, valor e data de vencimento.");
    if (!depositoId) return;
    setSalvando(true);
    try {
      const rec = recorrentes.find((r) => r.id === form.recorrente);
      const dados: Record<string, unknown> = {
        descricao: form.descricao.trim().toUpperCase(), valor, vencimento: form.vencimento,
        observacoes: form.observacoes.trim() || null, recorrente_id: form.recorrente || null,
      };
      if (boleto) dados["boleto_path"] = await enviarArquivo(depositoId, boleto);
      else if (!editId && rec?.boleto_path) dados["boleto_path"] = rec.boleto_path;
      if (recibo) dados["recibo_path"] = await enviarArquivo(depositoId, recibo);
      const { error } = editId
        ? await supabase.from("pagamentos").update(dados as never).eq("id", editId)
        : await supabase.from("pagamentos").insert(dados as never);
      if (error) throw new Error("Não foi possível salvar o pagamento.");
      toast.success("Pagamento salvo.");
      setOpen(false); refresh();
    } catch (e) { toast.error((e as Error).message); } finally { setSalvando(false); }
  }
  const [confirmar, setConfirmar] = useState<Pagamento | null>(null);
  const [dataPag, setDataPag] = useState("");
  const [reciboPag, setReciboPag] = useState<File | null>(null);
  async function confirmarPagamento() {
    if (!confirmar || !depositoId || !dataPag || !reciboPag) return;
    setSalvando(true);
    try {
      const recibo_path = await enviarArquivo(depositoId, reciboPag);
      const { error } = await supabase.from("pagamentos").update({ pago: true, pago_em: new Date(`${dataPag}T12:00:00`).toISOString(), recibo_path }).eq("id", confirmar.id);
      if (error) throw new Error("Não foi possível confirmar o pagamento.");
      toast.success("Pagamento confirmado."); setConfirmar(null); refresh();
    } catch (e) { toast.error((e as Error).message); } finally { setSalvando(false); }
  }
  async function alternarPago(p: Pagamento) {
    if (!p.pago) {
      const h = new Date(); const z = (n: number) => String(n).padStart(2, "0");
      setDataPag(`${h.getFullYear()}-${z(h.getMonth() + 1)}-${z(h.getDate())}`); setReciboPag(null); setConfirmar(p);
      return;
    }
    const { error } = await supabase.from("pagamentos").update({ pago: !p.pago, pago_em: p.pago ? null : new Date().toISOString() }).eq("id", p.id);
    if (error) return toast.error("Não foi possível atualizar o pagamento.");
    refresh();
  }
  async function excluir(p: Pagamento) {
    if (!confirm(`Excluir o pagamento "${p.descricao}"?`)) return;
    const { error } = await supabase.from("pagamentos").delete().eq("id", p.id);
    if (error) return toast.error("Não foi possível excluir o pagamento.");
    toast.success("Pagamento excluído."); refresh();
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Gestão financeira" description="Contas a pagar do estabelecimento" actions={<Button onClick={novo}><Plus className="h-4 w-4" /> Novo Pagamento</Button>} />
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="pagamentos">Pagamentos</TabsTrigger>
          <TabsTrigger value="recorrentes">Pagamentos Recorrentes</TabsTrigger>
          <TabsTrigger value="totalizacao">Totalização</TabsTrigger>
        </TabsList>
        <TabsContent value="pagamentos" className="space-y-4">
          <Card><CardContent className="flex flex-wrap items-end gap-3 pt-6">
            <span className="pb-2 text-sm text-muted-foreground">Período</span>
            <FiltroData label="De" v={de} set={trocarDe} disabled={todos} />
            <FiltroData label="Até" v={ate} set={trocarAte} disabled={todos} />
          </CardContent></Card>
          <div className="flex flex-wrap items-center gap-4">
            <div className="relative w-full max-w-sm">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input className="pl-9" placeholder="BUSCAR PAGAMENTOS EFETUADOS OU PENDENTES" value={busca} onChange={(e) => setBusca(e.target.value)} />
            </div>
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              <Checkbox checked={todos} onCheckedChange={(c) => setTodos(c === true)} /> Buscar em todos os pagamentos (todos os períodos)
            </label>
          </div>
          <Card><Table>
            <TableHeader><TableRow>
              <TableHead className="w-12">Pago</TableHead><TableHead>Descrição</TableHead><TableHead>Valor</TableHead><TableHead>Vencimento</TableHead>
              <TableHead className="text-center">Boleto</TableHead><TableHead className="text-center">Recibo</TableHead><TableHead>Observações</TableHead><TableHead className="text-right">Ações</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {isLoading ? <TableRow><TableCell colSpan={8} className="text-center text-muted-foreground">Carregando...</TableCell></TableRow>
              : lista.length === 0 ? <TableRow><TableCell colSpan={8} className="text-center text-muted-foreground">Nenhum pagamento encontrado.</TableCell></TableRow>
              : lista.map((p) => (
                <TableRow key={p.id} className={p.pago ? "text-muted-foreground" : ""}>
                  <TableCell><Checkbox checked={p.pago} onCheckedChange={() => alternarPago(p)} aria-label="Marcar como pago" /></TableCell>
                  <TableCell className={p.pago ? "line-through" : "font-medium"}>{p.descricao}</TableCell>
                  <TableCell>{brl(Number(p.valor))}</TableCell>
                  <TableCell>{dataBR(p.vencimento)}</TableCell>
                  <TableCell className="text-center">{p.boleto_path ? <Button size="icon" variant="ghost" onClick={() => abrirArquivo(p.boleto_path!)} aria-label="Ver boleto"><Eye className="h-4 w-4" /></Button> : "-"}</TableCell>
                  <TableCell className="text-center">{p.recibo_path ? <Button size="icon" variant="ghost" onClick={() => abrirArquivo(p.recibo_path!)} aria-label="Ver recibo"><Eye className="h-4 w-4" /></Button> : "-"}</TableCell>
                  <TableCell>{p.observacoes || "-"}</TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    <Button size="icon" variant="ghost" onClick={() => editar(p)} aria-label="Editar"><Pencil className="h-4 w-4" /></Button>
                    <Button size="icon" variant="ghost" className="text-destructive" onClick={() => excluir(p)} aria-label="Excluir"><Trash2 className="h-4 w-4" /></Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table></Card>
          {lista.length > 0 && (
            <div className="flex flex-wrap justify-end gap-6 text-sm">
              <span>Pendente: <b>{brl(lista.filter((p) => !p.pago).reduce((s, p) => s + Number(p.valor), 0))}</b></span>
              <span>Pago: <b>{brl(lista.filter((p) => p.pago).reduce((s, p) => s + Number(p.valor), 0))}</b></span>
            </div>
          )}
        </TabsContent>
        <TabsContent value="recorrentes">
          <Recorrentes recorrentes={recorrentes} depositoId={depositoId} onChange={refresh} />
        </TabsContent>
        <TabsContent value="totalizacao" className="space-y-4">
          <Card><CardContent className="flex flex-wrap items-end gap-3 pt-6">
            <span className="pb-2 text-sm text-muted-foreground">Período</span>
            <FiltroData label="De" v={de} set={trocarDe} disabled={todos} />
            <FiltroData label="Até" v={ate} set={trocarAte} disabled={todos} />
            <label className="flex items-center gap-2 pb-2 text-sm text-muted-foreground">
              <Checkbox checked={todos} onCheckedChange={(c) => setTodos(c === true)} /> Todos os períodos
            </label>
          </CardContent></Card>
          <Totalizacao depositoId={depositoId} periodo={todos ? null : periodo} pendentes={pagamentos.filter((p) => !p.pago).reduce((s, p) => s + Number(p.valor), 0)} pagas={pagamentos.filter((p) => p.pago).reduce((s, p) => s + Number(p.valor), 0)} />
        </TabsContent>
      </Tabs>
      <Dialog open={!!confirmar} onOpenChange={(o) => !o && setConfirmar(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Enviar Recibo</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">Para confirmar o pagamento, é obrigatório anexar o comprovante/recibo.</p>
          <div className="space-y-2">
            <Label htmlFor="data-pagamento">Data do Pagamento <span className="text-destructive">*</span></Label>
            <Input id="data-pagamento" type="date" value={dataPag} onChange={(e) => setDataPag(e.target.value)} />
          </div>
          <div className="space-y-2"><Label>Recibo <span className="text-destructive">*</span></Label><Anexo label="Anexar recibo" file={reciboPag} onChange={setReciboPag} /></div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmar(null)}>Cancelar</Button>
            <Button onClick={confirmarPagamento} disabled={salvando || !dataPag || !reciboPag}>Confirmar Pagamento</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>{editId ? "Editar Pagamento" : "Novo Pagamento"}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div><Label>Pagamento Recorrente</Label>
              <Select value={form.recorrente || "nenhum"} onValueChange={(v) => {
                const r = recorrentes.find((x) => x.id === v);
                setForm({ ...form, recorrente: v === "nenhum" ? "" : v, descricao: r ? r.nome : form.descricao });
              }}>
                <SelectTrigger><SelectValue placeholder="Selecione ou deixe em branco" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="nenhum">Selecione ou deixe em branco</SelectItem>
                  {recorrentes.map((r) => <SelectItem key={r.id} value={r.id}>{r.nome}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div><Label>Descrição <span className="text-destructive">*</span></Label><Input placeholder="DESCRIÇÃO DO PAGAMENTO" value={form.descricao} onChange={(e) => setForm({ ...form, descricao: e.target.value.toUpperCase() })} /></div>
            <div><Label>Valor <span className="text-destructive">*</span></Label><Input inputMode="decimal" placeholder="R$" value={form.valor} onChange={(e) => setForm({ ...form, valor: e.target.value })} /></div>
            <div><Label>Data de Vencimento <span className="text-destructive">*</span></Label><Input type="date" value={form.vencimento} onChange={(e) => setForm({ ...form, vencimento: e.target.value })} /></div>
            <div><Label>Observações</Label><Input placeholder="OPCIONAL" value={form.observacoes} onChange={(e) => setForm({ ...form, observacoes: e.target.value })} /></div>
            <div><Label>Boleto (opcional)</Label><Anexo label="Anexar boleto" file={boleto} onChange={setBoleto} /></div>
            {editId && <div><Label>Recibo (opcional)</Label><Anexo label="Anexar recibo" file={recibo} onChange={setRecibo} /></div>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
            <Button onClick={salvar} disabled={salvando}>{salvando ? "Salvando..." : "Salvar"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function FiltroData({ label, v, set, disabled }: { label: string; v: Date; set: (d: Date) => void; disabled: boolean }) {
  const [aberto, setAberto] = useState(false);
  return (
    <div className="space-y-1">
      <Label>{label}</Label>
      <Popover open={aberto} onOpenChange={setAberto}>
        <PopoverTrigger asChild>
          <Button type="button" variant="outline" disabled={disabled} aria-label={`${label} - data`} className="w-40 justify-start text-left font-normal">
            <CalendarIcon className="mr-2 h-4 w-4" />
            {format(v, "dd/MM/yyyy")}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="start">
          <Calendar
            mode="single"
            selected={v}
            onSelect={(d) => d && set(d)}
            initialFocus
            locale={ptBR}
            captionLayout="dropdown"
            formatters={{ formatMonthDropdown: (d) => format(d, "MMM", { locale: ptBR }) }}
            className={cn("p-3 pointer-events-auto")}
          />
          <div className="flex justify-end border-t p-2">
            <Button type="button" size="sm" onClick={() => setAberto(false)}>OK</Button>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}

function Recorrentes({ recorrentes, depositoId, onChange }: { recorrentes: Recorrente[]; depositoId: string | null; onChange: () => void }) {
  const [nome, setNome] = useState("");
  const [boleto, setBoleto] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  async function adicionar() {
    if (!nome.trim() || !depositoId) return toast.error("Informe o nome do pagamento recorrente.");
    setBusy(true);
    try {
      const boleto_path = boleto ? await enviarArquivo(depositoId, boleto) : null;
      const { error } = await supabase.from("pagamentos_recorrentes").insert({ nome: nome.trim().toUpperCase(), boleto_path } as never);
      if (error) throw new Error("Não foi possível adicionar o pagamento recorrente.");
      setNome(""); setBoleto(null); toast.success("Pagamento recorrente adicionado."); onChange();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <Card><CardContent className="space-y-4 pt-6">
      <h2 className="text-lg font-semibold">Gerenciar Pagamentos Recorrentes</h2>
      <div className="space-y-1"><Label>Nome do pagamento recorrente</Label>
        <div className="flex gap-2">
          <Input placeholder="EX: ALUGUEL ESCRITÓRIO" value={nome} onChange={(e) => setNome(e.target.value.toUpperCase())} />
          <Button onClick={adicionar} disabled={busy}><Plus className="h-4 w-4" /> Adicionar</Button>
        </div>
      </div>
      <div className="space-y-1"><Label>Boleto (opcional)</Label><Anexo label="Anexar boleto" file={boleto} onChange={setBoleto} /></div>
      {recorrentes.length === 0 && <p className="text-sm text-muted-foreground">Nenhum pagamento recorrente cadastrado.</p>}
      {recorrentes.map((r) => <RecorrenteCard key={r.id} r={r} depositoId={depositoId} onChange={onChange} />)}
    </CardContent></Card>
  );
}

function RecorrenteCard({ r, depositoId, onChange }: { r: Recorrente; depositoId: string | null; onChange: () => void }) {
  const [valor, setValor] = useState("");
  const [venc, setVenc] = useState("");
  const [boleto, setBoleto] = useState<File | null>(null);
  const [editando, setEditando] = useState(false);
  const [nome, setNome] = useState(r.nome);
  const [busy, setBusy] = useState(false);
  async function incluir() {
    const v = parseValor(valor);
    if (!(v > 0) || !venc || !depositoId) return toast.error("Informe valor e data de vencimento.");
    setBusy(true);
    try {
      const boleto_path = boleto ? await enviarArquivo(depositoId, boleto) : r.boleto_path;
      const { error } = await supabase.from("pagamentos").insert({ descricao: r.nome, valor: v, vencimento: venc, recorrente_id: r.id, boleto_path } as never);
      if (error) throw new Error("Não foi possível incluir o pagamento.");
      setValor(""); setVenc(""); setBoleto(null); toast.success("Pagamento incluído."); onChange();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }
  async function renomear() {
    if (!nome.trim()) return;
    const { error } = await supabase.from("pagamentos_recorrentes").update({ nome: nome.trim().toUpperCase() }).eq("id", r.id);
    if (error) return toast.error("Não foi possível renomear.");
    setEditando(false); onChange();
  }
  async function excluir() {
    if (!confirm(`Excluir o pagamento recorrente "${r.nome}"? Os pagamentos já lançados serão mantidos.`)) return;
    const { error } = await supabase.from("pagamentos_recorrentes").delete().eq("id", r.id);
    if (error) return toast.error("Não foi possível excluir.");
    onChange();
  }
  return (
    <div className="space-y-3 rounded-lg border p-4">
      <div className="flex items-center justify-between gap-2">
        {editando ? (
          <div className="flex flex-1 gap-2">
            <Input value={nome} onChange={(e) => setNome(e.target.value.toUpperCase())} />
            <Button size="icon" onClick={renomear} aria-label="Salvar nome"><Check className="h-4 w-4" /></Button>
            <Button size="icon" variant="ghost" onClick={() => { setNome(r.nome); setEditando(false); }} aria-label="Cancelar"><X className="h-4 w-4" /></Button>
          </div>
        ) : <h3 className="font-semibold">{r.nome}</h3>}
        {!editando && <div className="flex">
          {r.boleto_path && <Button size="icon" variant="ghost" onClick={() => abrirArquivo(r.boleto_path!)} aria-label="Ver boleto"><Eye className="h-4 w-4" /></Button>}
          <Button size="icon" variant="ghost" onClick={() => setEditando(true)} aria-label="Editar"><Pencil className="h-4 w-4" /></Button>
          <Button size="icon" variant="ghost" className="text-destructive" onClick={excluir} aria-label="Excluir"><Trash2 className="h-4 w-4" /></Button>
        </div>}
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        <div className="space-y-1"><Label>Valor <span className="text-destructive">*</span></Label><Input inputMode="decimal" placeholder="R$" value={valor} onChange={(e) => setValor(e.target.value)} /></div>
        <div className="space-y-1"><Label>Data Vencimento <span className="text-destructive">*</span></Label><Input type="date" value={venc} onChange={(e) => setVenc(e.target.value)} /></div>
        <div className="space-y-1"><Label>Boleto (opcional)</Label><Anexo label="Anexar" file={boleto} onChange={setBoleto} /></div>
      </div>
      <Button onClick={incluir} disabled={busy}><Plus className="h-4 w-4" /> Incluir Pagamento</Button>
    </div>
  );
}

function Totalizacao({ depositoId, periodo, pendentes, pagas }: { depositoId: string | null; periodo: { inicio: string; fim: string } | null; pendentes: number; pagas: number }) {
  const { data: receitas = 0 } = useQuery({
    queryKey: ["totalizacao-receitas", depositoId, periodo],
    enabled: !!depositoId,
    queryFn: async () => {
      // Receita = vendas finalizadas, exceto fiado (vai para "Fiado / A receber").
      // Mesma regra do Caixa: venda de entrega só conta quando a entrega foi concluída.
      let total = 0;
      for (let de = 0; ; de += 1000) {
        let q = supabase.from("vendas").select("total, forma_pagamento, tipo, entregas(status)").eq("status", "finalizada").neq("forma_pagamento", "fiado");
        if (periodo) q = q.gte("finalizada_em", new Date(`${periodo.inicio}T00:00:00`).toISOString()).lte("finalizada_em", new Date(`${periodo.fim}T23:59:59.999`).toISOString());
        const { data, error } = await q.order("id").range(de, de + 999);
        if (error) throw error;
        total += (data ?? []).reduce((s: number, v: any) => {
          if (v.tipo === "entrega") {
            const ent = Array.isArray(v.entregas) ? v.entregas[0] : v.entregas;
            if (ent?.status !== "entregue") return s;
          }
          return s + Number(v.total ?? 0);
        }, 0);
        if (!data || data.length < 1000) break;
      }
      return total;
    },
  });
  const { data: fiado = 0 } = useQuery({
    queryKey: ["totalizacao-fiado", depositoId],
    enabled: !!depositoId,
    queryFn: async () => {
      const { data, error } = await supabase.from("v_cliente_saldo").select("saldo");
      if (error) throw error;
      return (data ?? []).reduce((s: number, r: any) => s + Math.max(0, Number(r.saldo ?? 0)), 0);
    },
  });
  const despesas = pendentes + pagas;
  const resultado = receitas - despesas;
  const cards = [
    { t: "Receitas (vendas)", v: receitas, c: "text-emerald-400" },
    { t: "Despesas pendentes", v: pendentes, c: "text-red-400" },
    { t: "Despesas pagas", v: pagas, c: "text-red-400" },
    { t: "Total de Despesas", v: despesas, c: "text-red-400" },
    { t: "Resultado financeiro", v: resultado, c: resultado >= 0 ? "text-emerald-400" : "text-red-400" },
    { t: "Fiado / A receber", v: fiado, c: "text-amber-400" },
  ];
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {cards.map((k) => (
        <Card key={k.t}><CardContent className="pt-6">
          <p className="text-sm text-muted-foreground">{k.t}</p>
          <p className={`mt-1 text-2xl font-bold ${k.c}`}>{brl(k.v)}</p>
        </CardContent></Card>
      ))}
    </div>
  );
}
