import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Search, Wallet, FileText, Printer } from "lucide-react";
import { toast } from "sonner";
import { useEmpresa, enderecoLinha } from "@/hooks/useEmpresa";
import { printThermal, center, sep, row } from "@/lib/thermalPrint";
import { CurrencyInput } from "@/components/CurrencyInput";

export const Route = createFileRoute("/_authenticated/fiado")({
  head: () => ({ meta: [{ title: "Fiado / Conta Corrente — Gestão Total" }] }),
  component: FiadoPage,
});

const brl = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

interface Lancamento {
  id: string;
  tipo: "debito" | "credito";
  valor: number;
  descricao: string | null;
  forma_pagamento: string | null;
  created_at: string;
}

function FiadoPage() {
  const qc = useQueryClient();
  const { data: empresa } = useEmpresa();
  const [search, setSearch] = useState("");
  const [openCliente, setOpenCliente] = useState<{ id: string; nome: string } | null>(null);
  const [pagto, setPagto] = useState({ valor: "", forma: "dinheiro", descricao: "" });
  const hojeStr = new Date().toISOString().slice(0, 10);
  const inicioMesStr = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10);
  const [de, setDe] = useState(inicioMesStr);
  const [ate, setAte] = useState(hojeStr);

  const { data: rows = [], isLoading } = useQuery({
    queryKey: ["fiado-clientes"],
    queryFn: async () => {
      const { data: cli, error } = await supabase
        .from("clientes")
        .select("id, nome, cpf, telefone, limite_fiado")
        .order("nome");
      if (error) throw error;
      const { data: saldos } = await supabase.from("v_cliente_saldo").select("cliente_id, saldo");
      const map = new Map((saldos ?? []).map((s: any) => [s.cliente_id, Number(s.saldo)]));
      return (cli ?? []).map((c: any) => ({ ...c, saldo: map.get(c.id) ?? 0 }));
    },
  });

  const filtered = useMemo(
    () =>
      rows.filter((c: any) =>
        [c.nome, c.cpf ?? ""].some((v: string) =>
          v.toLowerCase().includes(search.toLowerCase()),
        ),
      ),
    [rows, search],
  );

  const totais = useMemo(() => {
    const devendo = rows.filter((c: any) => c.saldo > 0);
    const total = devendo.reduce((acc: number, c: any) => acc + c.saldo, 0);
    return { qtd: devendo.length, total };
  }, [rows]);

  const { data: extrato = [] } = useQuery({
    queryKey: ["fiado-extrato", openCliente?.id],
    queryFn: async () => {
      if (!openCliente) return [];
      const { data, error } = await supabase
        .from("cliente_lancamentos")
        .select("*")
        .eq("cliente_id", openCliente.id)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data as Lancamento[];
    },
    enabled: !!openCliente,
  });

  const saldoCliente = useMemo(
    () =>
      extrato.reduce(
        (acc, l) => acc + (l.tipo === "debito" ? Number(l.valor) : -Number(l.valor)),
        0,
      ),
    [extrato],
  );

  const extratoFiltrado = useMemo(() => {
    const ini = new Date(de + "T00:00:00").getTime();
    const fim = new Date(ate + "T23:59:59").getTime();
    return [...extrato]
      .filter((l) => {
        const t = new Date(l.created_at).getTime();
        return t >= ini && t <= fim;
      })
      .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
  }, [extrato, de, ate]);

  function imprimirExtrato() {
    if (!openCliente) return;
    const lines: string[] = [];
    if (empresa?.nome_fantasia || empresa?.razao_social) {
      lines.push(center(String(empresa.nome_fantasia ?? empresa.razao_social)));
      if (empresa.cnpj) lines.push(center(`CNPJ: ${empresa.cnpj}`));
      const end = enderecoLinha(empresa);
      if (end) lines.push(center(end));
    }
    lines.push(sep("="));
    lines.push(center("EXTRATO DE CONTA CORRENTE"));
    lines.push(center(openCliente.nome));
    lines.push(center(`Período: ${new Date(de).toLocaleDateString("pt-BR")} a ${new Date(ate).toLocaleDateString("pt-BR")}`));
    lines.push(sep("="));
    lines.push("Data       Descrição                                        Valor");
    lines.push(sep("-"));
    let saldo = 0;
    for (const l of extratoFiltrado) {
      const d = new Date(l.created_at).toLocaleDateString("pt-BR");
      const desc = (l.descricao ?? (l.tipo === "debito" ? "Compra" : "Pagamento")).slice(0, 48);
      const sinal = l.tipo === "debito" ? "+" : "-";
      const val = `${sinal}${brl(Number(l.valor))}`;
      saldo += l.tipo === "debito" ? Number(l.valor) : -Number(l.valor);
      lines.push(`${d.padEnd(10)} ${desc.padEnd(49)} ${val.padStart(18)}`);
    }
    lines.push(sep("-"));
    lines.push(row("Saldo do período", brl(saldo)));
    lines.push(row("Saldo atual", brl(saldoCliente)));
    lines.push(sep("="));
    printThermal(lines, "Extrato");
  }

  async function registrarPagamento() {
    if (!openCliente) return;
    const valor = Number(pagto.valor.replace(",", "."));
    if (!valor || valor <= 0) return toast.error("Informe um valor válido");
    const { error } = await supabase.rpc("registrar_pagamento_fiado", {
      _cliente_id: openCliente.id,
      _valor: valor,
      _forma_pagamento: pagto.forma,
      _descricao: pagto.descricao || undefined,
    });
    if (error) return toast.error(error.message);
    toast.success("Pagamento registrado");
    setPagto({ valor: "", forma: "dinheiro", descricao: "" });
    qc.invalidateQueries({ queryKey: ["fiado-extrato", openCliente.id] });
    qc.invalidateQueries({ queryKey: ["fiado-clientes"] });
  }


  return (
    <div>
      <PageHeader
        title="Fiado / Conta corrente"
        description="Saldo devedor por cliente, extrato e recebimentos."
      />

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-4">
        <Card><CardContent className="p-4">
          <div className="text-xs text-muted-foreground">Clientes devendo</div>
          <div className="text-2xl font-bold">{totais.qtd}</div>
        </CardContent></Card>
        <Card><CardContent className="p-4">
          <div className="text-xs text-muted-foreground">Total a receber</div>
          <div className="text-2xl font-bold text-warning">{brl(totais.total)}</div>
        </CardContent></Card>
        <Card><CardContent className="p-4">
          <div className="text-xs text-muted-foreground">Total de clientes</div>
          <div className="text-2xl font-bold">{rows.length}</div>
        </CardContent></Card>
      </div>

      <div className="relative mb-3 max-w-sm">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input className="pl-9" placeholder="Buscar cliente..." value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      <Card>
        <CardContent className="p-0 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Cliente</TableHead>
                <TableHead>Telefone</TableHead>
                <TableHead className="text-right">Limite</TableHead>
                <TableHead className="text-right">Saldo</TableHead>
                <TableHead className="text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground">Carregando...</TableCell></TableRow>}
              {!isLoading && filtered.length === 0 && <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground">Nenhum cliente encontrado.</TableCell></TableRow>}
              {filtered.map((c: any) => (
                <TableRow key={c.id}>
                  <TableCell className="font-medium">{c.nome}</TableCell>
                  <TableCell>{c.telefone ?? "-"}</TableCell>
                  <TableCell className="text-right">{brl(Number(c.limite_fiado ?? 0))}</TableCell>
                  <TableCell className={`text-right font-semibold ${c.saldo > 0 ? "text-warning" : "text-muted-foreground"}`}>
                    {brl(c.saldo)}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button size="sm" variant="outline" onClick={() => setOpenCliente({ id: c.id, nome: c.nome })}>
                      <FileText className="h-4 w-4 mr-1" /> Extrato
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Sheet open={!!openCliente} onOpenChange={(o) => !o && setOpenCliente(null)}>
        <SheetContent className="w-full sm:max-w-xl overflow-y-auto">
          <SheetHeader>
            <SheetTitle>Extrato — {openCliente?.nome}</SheetTitle>
          </SheetHeader>

          <div className="mt-4 p-3 rounded-lg border bg-muted/30 flex items-center justify-between">
            <div>
              <div className="text-xs text-muted-foreground">Saldo atual</div>
              <div className={`text-2xl font-bold ${saldoCliente > 0 ? "text-warning" : "text-success"}`}>
                {brl(saldoCliente)}
              </div>
            </div>
            <Wallet className="h-8 w-8 text-muted-foreground" />
          </div>

          <div className="mt-4 p-3 rounded-lg border space-y-3">
            <h3 className="text-sm font-semibold">Registrar pagamento</h3>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label>Valor</Label>
                <Input inputMode="decimal" placeholder="0,00" value={pagto.valor}
                  onChange={(e) => setPagto({ ...pagto, valor: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label>Forma</Label>
                <Select value={pagto.forma} onValueChange={(v) => setPagto({ ...pagto, forma: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="dinheiro">Dinheiro</SelectItem>
                    <SelectItem value="pix">PIX</SelectItem>
                    <SelectItem value="debito">Cartão Débito</SelectItem>
                    <SelectItem value="credito">Cartão Crédito</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1">
              <Label>Descrição (opcional)</Label>
              <Input value={pagto.descricao} onChange={(e) => setPagto({ ...pagto, descricao: e.target.value })} />
            </div>
            <Button className="w-full" onClick={registrarPagamento}>Registrar pagamento</Button>
          </div>

          <div className="mt-5 flex items-end gap-2 flex-wrap">
            <div className="space-y-1">
              <Label className="text-xs">De</Label>
              <Input type="date" value={de} onChange={(e) => setDe(e.target.value)} className="h-9 w-[140px]" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Até</Label>
              <Input type="date" value={ate} onChange={(e) => setAte(e.target.value)} className="h-9 w-[140px]" />
            </div>
            <Button size="sm" variant="outline" onClick={imprimirExtrato} className="ml-auto">
              <Printer className="h-4 w-4 mr-1" /> Imprimir
            </Button>
          </div>

          <h3 className="mt-3 mb-2 text-sm font-semibold">Lançamentos</h3>
          <div className="border rounded-lg overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Data</TableHead>
                  <TableHead>Descrição</TableHead>
                  <TableHead className="text-right">Valor</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {extratoFiltrado.length === 0 && (
                  <TableRow><TableCell colSpan={3} className="text-center text-muted-foreground">Sem movimentações no período.</TableCell></TableRow>
                )}
                {extratoFiltrado.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell className="text-xs">{new Date(l.created_at).toLocaleString("pt-BR")}</TableCell>
                    <TableCell className="text-sm">
                      {l.descricao ?? (l.tipo === "debito" ? "Débito" : "Crédito")}
                      {l.forma_pagamento && <span className="text-xs text-muted-foreground ml-1">({l.forma_pagamento})</span>}
                    </TableCell>
                    <TableCell className={`text-right font-semibold ${l.tipo === "debito" ? "text-warning" : "text-success"}`}>
                      {l.tipo === "debito" ? "+" : "-"} {brl(Number(l.valor))}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
