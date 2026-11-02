import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ReportActions } from "@/components/ReportActions";
import { History, Search, X } from "lucide-react";

export const Route = createFileRoute("/_authenticated/auditoria")({
  head: () => ({ meta: [{ title: "Auditoria — Entregas.net.br" }] }),
  component: AuditoriaPage,
});

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const ENTIDADE_LABELS: Record<string, string> = {
  vendas: "Venda",
  venda_itens: "Item de venda",
  produtos: "Produto",
  clientes: "Cliente",
  cliente_enderecos: "Endereço de cliente",
  cliente_lancamentos: "Fiado / Conta corrente",
  funcionarios: "Equipe",
  fornecedores: "Fornecedor",
  categorias: "Categoria",
  subcategorias: "Subcategoria",
  cargos: "Cargo",
  entregas: "Entrega",
  cortesias: "Cortesia / Desperdício",
  cortesia_itens: "Item de cortesia",
  pedidos_app: "Pedido do app",
  caixa_sessoes: "Sessão de caixa",
  caixa_movimentos: "Movimento de caixa",
  estoque_movimentos: "Movimento de estoque",
  nfce_notas: "NFC-e",
  empresa_config: "Configurações da empresa",
  depositos: "Estabelecimento",
  profiles: "Usuário",
  usuario_depositos: "Vínculo com estabelecimento",
  user_roles: "Permissão de usuário",
  acesso: "Acesso / Senha",
};

const ACAO_LABELS: Record<string, string> = {
  insert: "Inclusão",
  update: "Alteração",
  delete: "Exclusão",
  criacao_usuario: "Criação de usuário",
  exclusao_usuario: "Exclusão de usuário",
  reset_senha: "Senha resetada",
  troca_senha: "Troca de senha",
  correcao_caixa: "Correção de caixa",
};

function entidadeLabel(e: string) {
  return ENTIDADE_LABELS[e] ?? e;
}
function acaoLabel(a: string) {
  return ACAO_LABELS[a] ?? a;
}
function acaoCor(a: string): "default" | "secondary" | "destructive" | "outline" {
  if (a === "insert" || a === "criacao_usuario") return "default";
  if (a === "delete" || a === "exclusao_usuario") return "destructive";
  return "secondary";
}

function hoje() {
  return new Date().toISOString().slice(0, 10);
}
function inicioMes() {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0, 10);
}

interface AuditRow {
  id: string;
  created_at: string;
  acao: string;
  entidade: string;
  descricao: string;
  user_nome: string | null;
  valor: number | null;
  registro_id: string | null;
  detalhes: any;
}

function AuditoriaPage() {
  const [de, setDe] = useState(inicioMes());
  const [ate, setAte] = useState(hoje());
  const [texto, setTexto] = useState("");
  const [entidade, setEntidade] = useState("todas");
  const [acao, setAcao] = useState("todas");
  const [usuario, setUsuario] = useState("todos");
  const [valorMin, setValorMin] = useState("");
  const [valorMax, setValorMax] = useState("");

  const periodo = useMemo(() => {
    const ini = new Date(de + "T00:00:00").toISOString();
    const fim = new Date(ate + "T23:59:59.999").toISOString();
    return { ini, fim };
  }, [de, ate]);

  const { data: rows = [], isLoading } = useQuery({
    queryKey: ["auditoria", periodo.ini, periodo.fim],
    queryFn: async () => {
      const all: AuditRow[] = [];
      let from = 0;
      const pageSize = 1000;
      for (;;) {
        const { data, error } = await supabase
          .from("auditoria" as any)
          .select("id, created_at, acao, entidade, descricao, user_nome, valor, registro_id, detalhes")
          .gte("created_at", periodo.ini)
          .lte("created_at", periodo.fim)
          .order("created_at", { ascending: false })
          .range(from, from + pageSize - 1);
        if (error) throw error;
        const batch = (data ?? []) as unknown as AuditRow[];
        all.push(...batch);
        if (batch.length < pageSize) break;
        from += pageSize;
      }
      return all;
    },
  });

  const entidades = useMemo(
    () => [...new Set(rows.map((r) => r.entidade))].sort((a, b) => entidadeLabel(a).localeCompare(entidadeLabel(b), "pt-BR")),
    [rows],
  );
  const acoes = useMemo(() => [...new Set(rows.map((r) => r.acao))].sort(), [rows]);
  const usuarios = useMemo(
    () => [...new Set(rows.map((r) => r.user_nome).filter((n): n is string => !!n))].sort((a, b) => a.localeCompare(b, "pt-BR")),
    [rows],
  );

  const filtrados = useMemo(() => {
    const t = texto.trim().toLowerCase();
    const vMin = valorMin.trim() ? Number(valorMin.replace(",", ".")) : null;
    const vMax = valorMax.trim() ? Number(valorMax.replace(",", ".")) : null;
    return rows.filter((r) => {
      if (entidade !== "todas" && r.entidade !== entidade) return false;
      if (acao !== "todas" && r.acao !== acao) return false;
      if (usuario !== "todos" && r.user_nome !== usuario) return false;
      if (vMin != null && !Number.isNaN(vMin) && (r.valor == null || r.valor < vMin)) return false;
      if (vMax != null && !Number.isNaN(vMax) && (r.valor == null || r.valor > vMax)) return false;
      if (t) {
        const alvo = [r.descricao, r.user_nome ?? "", entidadeLabel(r.entidade), acaoLabel(r.acao), r.registro_id ?? "", r.valor != null ? String(r.valor) : ""]
          .join(" ")
          .toLowerCase();
        if (!alvo.includes(t)) return false;
      }
      return true;
    });
  }, [rows, texto, entidade, acao, usuario, valorMin, valorMax]);

  const limparFiltros = () => {
    setTexto("");
    setEntidade("todas");
    setAcao("todas");
    setUsuario("todos");
    setValorMin("");
    setValorMax("");
    setDe(inicioMes());
    setAte(hoje());
  };

  const buildSpec = () => ({
    title: "Auditoria do sistema",
    subtitle: `Período: ${new Date(de + "T00:00:00").toLocaleDateString("pt-BR")} a ${new Date(ate + "T00:00:00").toLocaleDateString("pt-BR")}`,
    columns: [
      { header: "Data/Hora", accessor: (r: AuditRow) => new Date(r.created_at).toLocaleString("pt-BR") },
      { header: "Usuário", accessor: (r: AuditRow) => r.user_nome ?? "Sistema" },
      { header: "Ação", accessor: (r: AuditRow) => acaoLabel(r.acao) },
      { header: "Registro", accessor: (r: AuditRow) => entidadeLabel(r.entidade) },
      { header: "Descrição", accessor: (r: AuditRow) => r.descricao || "—" },
      { header: "Valor", accessor: (r: AuditRow) => (r.valor != null ? brl(Number(r.valor)) : "—"), align: "right" as const },
    ],
    rows: filtrados,
  });

  return (
    <div>
      <PageHeader
        title="Auditoria"
        description="Todas as movimentações do sistema: vendas, cadastros, exclusões, entregas, caixa e muito mais."
        actions={<ReportActions buildSpec={buildSpec} />}
      />

      <Card className="mb-4">
        <CardContent className="pt-4">
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-3 items-end">
            <div className="col-span-2">
              <Label className="text-xs">Buscar (nome, registro, valor...)</Label>
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Digite para buscar..." className="pl-8" />
              </div>
            </div>
            <div>
              <Label className="text-xs">De</Label>
              <Input type="date" value={de} onChange={(e) => setDe(e.target.value)} />
            </div>
            <div>
              <Label className="text-xs">Até</Label>
              <Input type="date" value={ate} onChange={(e) => setAte(e.target.value)} />
            </div>
            <div>
              <Label className="text-xs">Registro</Label>
              <Select value={entidade} onValueChange={setEntidade}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="todas">Todos</SelectItem>
                  {entidades.map((e) => (
                    <SelectItem key={e} value={e}>{entidadeLabel(e)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs">Ação</Label>
              <Select value={acao} onValueChange={setAcao}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="todas">Todas</SelectItem>
                  {acoes.map((a) => (
                    <SelectItem key={a} value={a}>{acaoLabel(a)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs">Usuário</Label>
              <Select value={usuario} onValueChange={setUsuario}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todos</SelectItem>
                  {usuarios.map((u) => (
                    <SelectItem key={u} value={u}>{u}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex gap-2">
              <div className="flex-1">
                <Label className="text-xs">Valor mín.</Label>
                <Input inputMode="decimal" value={valorMin} onChange={(e) => setValorMin(e.target.value)} placeholder="0,00" />
              </div>
              <div className="flex-1">
                <Label className="text-xs">Valor máx.</Label>
                <Input inputMode="decimal" value={valorMax} onChange={(e) => setValorMax(e.target.value)} placeholder="0,00" />
              </div>
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between">
            <p className="text-sm text-muted-foreground">
              {filtrados.length} registro{filtrados.length === 1 ? "" : "s"} encontrado{filtrados.length === 1 ? "" : "s"}
            </p>
            <Button variant="ghost" size="sm" onClick={limparFiltros}>
              <X className="h-4 w-4 mr-1" /> Limpar filtros
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="pt-4">
          {isLoading ? (
            <p className="text-sm text-muted-foreground py-8 text-center">Carregando auditoria...</p>
          ) : filtrados.length === 0 ? (
            <div className="py-12 text-center text-muted-foreground">
              <History className="h-10 w-10 mx-auto mb-3 opacity-40" />
              <p className="text-sm">Nenhuma movimentação encontrada para os filtros selecionados.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Data/Hora</TableHead>
                    <TableHead>Usuário</TableHead>
                    <TableHead>Ação</TableHead>
                    <TableHead>Registro</TableHead>
                    <TableHead>Descrição</TableHead>
                    <TableHead className="text-right">Valor</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtrados.slice(0, 500).map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="whitespace-nowrap text-xs">
                        {new Date(r.created_at).toLocaleString("pt-BR")}
                      </TableCell>
                      <TableCell className="text-xs">{r.user_nome ?? "Sistema"}</TableCell>
                      <TableCell>
                        <Badge variant={acaoCor(r.acao)} className="text-[10px]">{acaoLabel(r.acao)}</Badge>
                      </TableCell>
                      <TableCell className="text-xs">{entidadeLabel(r.entidade)}</TableCell>
                      <TableCell className="text-xs max-w-[320px] truncate" title={r.descricao}>
                        {r.descricao || "—"}
                      </TableCell>
                      <TableCell className="text-right text-xs whitespace-nowrap">
                        {r.valor != null ? brl(Number(r.valor)) : "—"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {filtrados.length > 500 && (
                <p className="text-xs text-muted-foreground text-center py-3">
                  Exibindo 500 de {filtrados.length} registros — refine os filtros ou exporte para ver todos.
                </p>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
