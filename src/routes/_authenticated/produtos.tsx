import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Pencil, Trash2, Search, AlertTriangle, Upload, ImageIcon, Boxes } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { caminhoDaImagemDaLoja } from "@/lib/imagens-loja";
import { formatCurrency } from "@/lib/validators";
import { CurrencyInput } from "@/components/CurrencyInput";
import { useDepositoAtual } from "@/hooks/useDepositoAtual";
import { useAuth } from "@/hooks/useAuth";
import { FileSpreadsheet, FileUp } from "lucide-react";
import { gerarFormulario, lerPlanilha } from "@/lib/produtos-planilha";
import { removerProdutoPreservandoHistorico } from "@/lib/produto-remocao";
import { AjustarEstoqueDialog } from "@/components/AjustarEstoqueDialog";
import { ProdutoOpcoesSection } from "@/components/ProdutoOpcoesSection";
import { ProdutoEmbalagensSection } from "@/components/ProdutoEmbalagensSection";

export const Route = createFileRoute("/_authenticated/produtos")({
  head: () => ({ meta: [
    { title: "Produtos — Entregas.net.br" },
    { name: "description", content: "Cadastro de produtos, tags, categorias, preços e estoque do estabelecimento." },
    { property: "og:title", content: "Produtos — Entregas.net.br" },
    { property: "og:description", content: "Gerencie os produtos e seus vínculos com as tags do catálogo." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  validateSearch: (s: Record<string, unknown>) => ({ edit: typeof s.edit === "string" ? s.edit : undefined }),
  component: ProdutosPage,
});

interface Produto {
  id: string;
  codigo: string | null;
  descricao: string;
  categoria: string | null;
  categoria_id: string | null;
  tags?: string[];
  categorias?: { nome: string; prefixo: number } | null;
  unidade: string;
  preco_custo: number;
  preco_venda: number;
  preco_loja: number;
  mostrar_cardapio: boolean;
  mostrar_app: boolean;
  estoque_atual: number;
  estoque_minimo: number;
  fornecedor_id: string | null;
  fornecedores?: { razao_social: string } | null;
  ativo: boolean;
}

const empty = {
  codigo: "",
  descricao: "", tag_ids: [] as string[], categoria_id: "", subcategoria_id: "", unidade: "UN",
  preco_custo: "0", preco_venda: "0", preco_loja: "0",
  mostrar_cardapio: false, mostrar_app: false, vendas_pausada: false, pausar_sem_estoque: false,
  mostrar_detalhes: false, detalhes: "", imagem_url: "",
  estoque_atual: "0", estoque_minimo: "0",
  fornecedor_id: "", ativo: true, ncm: "", cfop: "5102",
};

function ProdutosPage() {
  const qc = useQueryClient();
  const { depositoId } = useDepositoAtual();
  const navigate = Route.useNavigate();
  const { edit: editParam } = Route.useSearch();
  const [open, setOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState({ ...empty });
  const [search, setSearch] = useState("");
  const { isAdminOrManager, isMaster } = useAuth();
  const podeImportar = isAdminOrManager || isMaster;
  const [formOpen, setFormOpen] = useState(false);
  const [importando, setImportando] = useState(false);
  const [removendoId, setRemovendoId] = useState<string | null>(null);
  // "Ajustar estoque": o estoque só muda por estoque_ajustar (0063), nunca pelo formulário.
  const [ajustando, setAjustando] = useState<Produto | null>(null);

  const { data: produtos = [], isLoading } = useQuery({
    queryKey: ["produtos"],
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("produtos")
        .select("*, fornecedores(razao_social), categorias(nome, prefixo)")
        .order("codigo");
      if (error) throw error;
      return data as Produto[];
    },
  });

  const { data: tags = [] } = useQuery({
    queryKey: ["tags"],
    queryFn: async () => {
      const { data, error } = await supabase.from("tags")
        .select("id, nome, modo_preco, habilitada, ordem").order("ordem").order("nome");
      if (error) throw error;
      return data ?? [];
    },
  });

  const { data: vinculos = [] } = useQuery({
    queryKey: ["produto-tags"],
    queryFn: async () => {
      const { data, error } = await supabase.from("produto_tags").select("produto_id, tag_id");
      if (error) throw error;
      return data as Array<{ produto_id: string; tag_id: string }>;
    },
  });

  const { data: categorias = [] } = useQuery({
    queryKey: ["categorias-mini"],
    queryFn: async () => {
      const { data } = await supabase.from("categorias").select("id, nome, prefixo").order("nome");
      return data ?? [];
    },
  });

  const { data: subcategorias = [] } = useQuery({
    queryKey: ["subcategorias"],
    queryFn: async () => {
      const { data } = await (supabase as any).from("subcategorias").select("id, nome, categoria_id").order("nome");
      return (data ?? []) as Array<{ id: string; nome: string; categoria_id: string }>;
    },
  });

  const { data: fornecedores = [] } = useQuery({
    queryKey: ["fornecedores-mini"],
    queryFn: async () => {
      const { data } = await supabase.from("fornecedores").select("id, razao_social").order("razao_social");
      return data ?? [];
    },
  });

  const tagsPorProduto = new Map<string, string[]>();
  for (const v of vinculos) {
    const arr = tagsPorProduto.get(v.produto_id) ?? [];
    arr.push(v.tag_id);
    tagsPorProduto.set(v.produto_id, arr);
  }
  const tagNome = new Map((tags as Array<{ id: string; nome: string }>).map((t) => [t.id, t.nome]));

  const filtered = produtos.filter((p) =>
    p.ativo && [p.descricao, p.codigo ?? "", p.categorias?.nome ?? ""].some((v) => v.toLowerCase().includes(search.toLowerCase())),
  );

  function startNew() { setEditId(null); setForm({ ...empty }); setOpen(true); }

  async function startEdit(p: Produto) {
    setEditId(p.id);
    setForm({
      codigo: p.codigo ?? "",
      descricao: p.descricao,
      tag_ids: tagsPorProduto.get(p.id) ?? [],
      categoria_id: p.categoria_id ?? "",
      subcategoria_id: (p as any).subcategoria_id ?? "",
      unidade: p.unidade,
      preco_custo: String(p.preco_custo),
      preco_venda: String(p.preco_venda),
      preco_loja: String(p.preco_loja ?? 0),
      mostrar_cardapio: !!p.mostrar_cardapio,
      mostrar_app: !!p.mostrar_app,
      vendas_pausada: !!(p as any).vendas_pausada,
      pausar_sem_estoque: !!(p as any).pausar_sem_estoque,
      mostrar_detalhes: !!(p as any).mostrar_detalhes,
      detalhes: (p as any).detalhes ?? "",
      imagem_url: (p as any).imagem_url ?? "",
      estoque_atual: String(p.estoque_atual),
      estoque_minimo: String(p.estoque_minimo),
      fornecedor_id: p.fornecedor_id ?? "",
      ativo: p.ativo,
      ncm: (p as any).ncm ?? "",
      cfop: (p as any).cfop ?? "5102",
    });
    setOpen(true);
  }

  useEffect(() => {
    if (editParam && produtos.length > 0) {
      const p = produtos.find((x) => x.id === editParam);
      if (p) startEdit(p);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editParam, produtos]);

  function handleOpenChange(v: boolean) {
    setOpen(v);
    if (!v && editParam) navigate({ search: { edit: undefined } as any, replace: true });
  }

  const [enviandoImg, setEnviandoImg] = useState(false);
  async function enviarImagem(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    let path: string;
    try { path = caminhoDaImagemDaLoja(depositoId, "produtos", file.name); }
    catch (err) { return toast.error((err as Error).message); }
    setEnviandoImg(true);
    const { error } = await supabase.storage.from("empresa").upload(path, file, { upsert: true });
    if (error) { setEnviandoImg(false); return toast.error("Falha ao enviar a imagem: " + error.message); }
    const { data } = await supabase.storage.from("empresa").createSignedUrl(path, 60 * 60 * 24 * 365 * 10);
    setEnviandoImg(false);
    if (data?.signedUrl) setForm((f) => ({ ...f, imagem_url: data.signedUrl }));
  }

  async function save() {
    if (!form.descricao.trim()) return toast.error("Informe o nome do produto");
    if (!form.categoria_id) return toast.error("Selecione uma categoria");
    const payload: any = {
      descricao: form.descricao,
      categoria_id: form.categoria_id,
      subcategoria_id: form.subcategoria_id || null,
      unidade: form.unidade,
      preco_custo: Number(form.preco_custo) || 0,
      preco_venda: Number(form.preco_venda) || 0,
      preco_loja: Number(form.preco_loja) || 0,
      mostrar_cardapio: !!form.mostrar_cardapio,
      mostrar_app: !!form.mostrar_app,
      vendas_pausada: !!form.vendas_pausada,
      pausar_sem_estoque: !!form.pausar_sem_estoque,
      mostrar_detalhes: !!form.mostrar_detalhes,
      detalhes: form.mostrar_detalhes ? (form.detalhes.trim() || null) : null,
      imagem_url: form.mostrar_detalhes ? (form.imagem_url || null) : null,
      estoque_minimo: Number(form.estoque_minimo) || 0,
      fornecedor_id: form.fornecedor_id || null,
      ativo: form.ativo,
      ncm: form.ncm || null,
      cfop: form.cfop || "5102",
    };
    let produtoId: string;
    if (editId) {
      produtoId = editId;
      const novoCodigo = (form.codigo || "").trim();
      const atual = produtos.find((p) => p.id === editId);
      if (novoCodigo && novoCodigo !== (atual?.codigo ?? "")) {
        const { data: dup } = await supabase
          .from("produtos")
          .select("id")
          .eq("codigo", novoCodigo)
          .neq("id", editId)
          .maybeSingle();
        if (dup) return toast.error("Já existe um produto com esse código");
        payload.codigo = novoCodigo;
      }
      const { error } = await supabase.from("produtos").update(payload).eq("id", editId);
      if (error) return toast.error(error.message);
    } else {
      const { data: codigo, error: errCodigo } = await supabase.rpc("gerar_codigo_produto", { _categoria_id: form.categoria_id });
      if (errCodigo) return toast.error(errCodigo.message);
      // Só na criação: o estoque inicial entra com o produto e o banco grava o movimento.
      const { data: novo, error } = await supabase.from("produtos")
        .insert({ ...payload, codigo, estoque_atual: Number(form.estoque_atual) || 0 }).select("id").single();
      if (error) return toast.error(error.message);
      produtoId = novo.id;
    }
    // O produto pode pertencer a várias tags: reescreve todos os vínculos.
    const { error: errDel } = await supabase.from("produto_tags").delete().eq("produto_id", produtoId);
    if (errDel) return toast.error(errDel.message);
    if (form.tag_ids.length > 0) {
      if (!depositoId) return toast.error("Selecione um estabelecimento");
      const { error: errTags } = await supabase
        .from("produto_tags")
        .insert(form.tag_ids.map((tag_id) => ({ produto_id: produtoId, tag_id, deposito_id: depositoId })));
      if (errTags) return toast.error(errTags.message);
    }
    toast.success(editId ? "Produto atualizado" : "Produto cadastrado");
    setOpen(false);
    qc.invalidateQueries({ queryKey: ["produtos"] });
    qc.invalidateQueries({ queryKey: ["produto-tags"] });
    qc.invalidateQueries({ queryKey: ["portal-pedido-publico"] });
  }

  async function baixarFormulario(comEstoque: boolean) {
    setFormOpen(false);
    try {
      const linhas = comEstoque ? produtos.filter((p) => p.ativo).map((p) => ({
        codigo: p.codigo ?? "", descricao: p.descricao, categoria: p.categorias?.nome ?? "",
        tags: (tagsPorProduto.get(p.id) ?? []).map((id) => tagNome.get(id) ?? "").filter(Boolean).join("; "),
        custo: Number(p.preco_custo), venda_deposito: Number(p.preco_venda), venda_loja: Number(p.preco_loja ?? 0), estoque: Number(p.estoque_atual),
      })) : [];
      await gerarFormulario({
        linhas, categorias: categorias.map((c) => c.nome), tags: tags.map((t) => t.nome),
        nomeArquivo: comEstoque ? "produtos-estoque-atual.xlsx" : "produtos-formulario.xlsx",
      });
    } catch (e) { toast.error((e as Error).message || "Não foi possível gerar o formulário"); }
  }

  async function importarArquivo(file: File) {
    if (!depositoId) return toast.error("Selecione um estabelecimento");
    setImportando(true);
    try {
      const itens = await lerPlanilha(file);
      if (itens.length === 0) throw new Error("A planilha não tem produtos.");
      if (!confirm(`Todos os produtos cadastrados serão substituídos pelos ${itens.length} produtos da planilha. Continuar?`)) return;
      const { data, error } = await (supabase as any).rpc("produtos_importar", { _deposito_id: depositoId, _itens: itens });
      if (error) throw error;
      const r = data as { incluidos: number; atualizados: number; excluidos: number; inativados: number };
      toast.success(`Importação concluída: ${r.incluidos + r.atualizados} produtos na lista${r.inativados ? `; ${r.inativados} antigos com vendas ficaram inativos` : ""}.`);
      ["produtos", "produto-tags", "portal-pedido-publico"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
    } catch (e) { toast.error((e as Error).message || "Falha na importação"); }
    finally { setImportando(false); }
  }

  async function remove(p: Produto) {
    if (!depositoId || removendoId) return;
    if (!confirm(`Remover ${p.codigo ?? ""} — ${p.descricao}? Se houver vendas ou movimentações, o produto ficará inativo para preservar o histórico.`)) return;
    setRemovendoId(p.id);
    try {
      const resultado = await removerProdutoPreservandoHistorico({
        excluir: () => supabase.from("produtos").delete().eq("id", p.id).eq("deposito_id", depositoId).select("id").single(),
        inativar: () => supabase.from("produtos")
          .update({ ativo: false, mostrar_app: false, mostrar_cardapio: false })
          .eq("id", p.id).eq("deposito_id", depositoId).select("id").single(),
      });
      toast.success(resultado === "inativado" ? "Produto retirado do catálogo. Histórico de vendas preservado." : "Produto excluído");
      for (const key of ["produtos", "produto-tags", "portal-pedido-publico"]) {
        void qc.invalidateQueries({ queryKey: [key] });
      }
    } catch {
      toast.error("Não foi possível remover o produto. Tente novamente ou verifique sua permissão.");
    } finally {
      setRemovendoId(null);
    }
  }

  const custo = Number(form.preco_custo) || 0;
  const margemDep = (Number(form.preco_venda) || 0) - custo;
  const margemDepPct = custo > 0 ? (margemDep / custo) * 100 : 0;
  const margemLoja = (Number(form.preco_loja) || 0) - custo;
  const margemLojaPct = custo > 0 ? (margemLoja / custo) * 100 : 0;

  return (
    <div>
      <PageHeader
        title="Produtos"
        description="Cadastro de produtos com preço de custo, venda e controle de estoque."
        actions={<div className="flex flex-wrap gap-2">
          <Button onClick={startNew}><Plus className="h-4 w-4 mr-1" /> Novo produto</Button>
          {podeImportar && <Button variant="outline" disabled={importando} asChild>
            <label className="cursor-pointer"><FileUp className="h-4 w-4 mr-1" />{importando ? "Importando..." : "Importar lista"}
              <input type="file" accept=".xlsx,.xls" className="hidden" disabled={importando}
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void importarArquivo(f); }} />
            </label>
          </Button>}
          <Button variant="outline" onClick={() => setFormOpen(true)}><FileSpreadsheet className="h-4 w-4 mr-1" /> Gerar Formulário</Button>
        </div>}
      />

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Gerar Formulário</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">Deseja o formulário com o estoque atual ou vazio?</p>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => void baixarFormulario(false)}>Vazio</Button>
            <Button onClick={() => void baixarFormulario(true)}>Com estoque atual</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <div className="relative mb-3 max-w-sm">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input className="pl-9" placeholder="Buscar..." value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      <Card>
        <CardContent className="p-0 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="hidden md:table-cell">Código</TableHead>
                <TableHead>Descrição</TableHead>
                <TableHead className="hidden md:table-cell">Categoria</TableHead>
                <TableHead className="hidden md:table-cell">Tags</TableHead>
                <TableHead className="hidden text-right md:table-cell">Custo</TableHead>
                <TableHead className="text-right">Venda Estoque</TableHead>
                <TableHead className="text-right">Venda Loja</TableHead>
                <TableHead className="text-right">Estoque</TableHead>
                <TableHead className="text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && <TableRow><TableCell colSpan={9} className="text-center text-muted-foreground">Carregando...</TableCell></TableRow>}
              {!isLoading && filtered.length === 0 && <TableRow><TableCell colSpan={9} className="text-center text-muted-foreground">Nenhum produto.</TableCell></TableRow>}
              {filtered.map((p) => {
                const baixo = Number(p.estoque_atual) <= Number(p.estoque_minimo);
                return (
                  <TableRow key={p.id}>
                    <TableCell className="hidden font-mono text-xs md:table-cell">{p.codigo ?? "-"}</TableCell>
                    <TableCell className="min-w-[140px] font-medium">{p.descricao}</TableCell>
                    <TableCell className="hidden md:table-cell">{p.categorias?.nome ?? "-"}</TableCell>
                    <TableCell className="hidden md:table-cell">
                      <div className="flex flex-wrap gap-1">
                        {(tagsPorProduto.get(p.id) ?? []).map((id) => (
                          <span key={id} className="rounded bg-muted px-1.5 py-0.5 text-xs">{tagNome.get(id) ?? id}</span>
                        ))}
                        {(tagsPorProduto.get(p.id) ?? []).length === 0 && <span className="text-muted-foreground text-xs">—</span>}
                      </div>
                    </TableCell>
                    <TableCell className="hidden text-right md:table-cell">{formatCurrency(Number(p.preco_custo))}</TableCell>
                    <TableCell className="text-right font-semibold">{formatCurrency(Number(p.preco_venda))}</TableCell>
                    <TableCell className="text-right font-semibold">{formatCurrency(Number(p.preco_loja ?? 0))}</TableCell>
                    <TableCell className="text-right">
                      <span className={`inline-flex items-center gap-1 ${baixo ? "text-warning font-semibold" : ""}`}>
                        {baixo && <AlertTriangle className="h-3 w-3" />}
                        {Number(p.estoque_atual)} {p.unidade}
                      </span>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button size="icon" variant="ghost" aria-label={`Ajustar estoque de ${p.descricao}`} title="Ajustar estoque" onClick={() => setAjustando(p)}><Boxes className="h-4 w-4" /></Button>
                        <Button size="icon" variant="ghost" onClick={() => startEdit(p)}><Pencil className="h-4 w-4" /></Button>
                        <Button size="icon" variant="ghost" aria-label={`Remover produto ${p.codigo ?? p.descricao}`} title="Remover produto" disabled={removendoId !== null} onClick={() => remove(p)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editId ? "Editar produto" : "Novo produto"}</DialogTitle>
          </DialogHeader>

          <div className="grid grid-cols-12 gap-3">
            {editId && (
              <div className="col-span-12 md:col-span-3 space-y-2">
                <Label>Código</Label>
                <Input
                  value={form.codigo}
                  onChange={(e) => setForm({ ...form, codigo: e.target.value })}
                  placeholder="Ex: 0101"
                />
              </div>
            )}
            <div className={`col-span-12 ${editId ? "md:col-span-9" : ""} space-y-2`}>
              <Label>Produto *</Label>
              <Input value={form.descricao} onChange={(e) => setForm({ ...form, descricao: e.target.value })} />
            </div>
            <div className="col-span-12 space-y-3 rounded-md border bg-card/50 p-3">
              <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
                <Switch
                  checked={form.mostrar_detalhes}
                  onCheckedChange={(v) => setForm({ ...form, mostrar_detalhes: v })}
                  aria-label="Descrição do Produto"
                />
                Descrição do Produto
                <span className="text-xs font-normal text-muted-foreground">(aparece no app do celular)</span>
              </label>
              {form.mostrar_detalhes && (
                <div className="grid gap-3 md:grid-cols-[1fr_auto]">
                  <Textarea
                    rows={3}
                    placeholder="Ex.: Cerveja pilsen, 350 ml"
                    value={form.detalhes}
                    onChange={(e) => setForm({ ...form, detalhes: e.target.value })}
                  />
                  <div className="flex flex-col items-center gap-2">
                    {form.imagem_url ? (
                      <img src={form.imagem_url} alt="Imagem do produto" className="h-20 w-20 rounded-md border object-cover" />
                    ) : (
                      <div className="flex h-20 w-20 items-center justify-center rounded-md border border-dashed text-muted-foreground">
                        <ImageIcon className="h-6 w-6" />
                      </div>
                    )}
                    <Label htmlFor="produto-imagem" className="cursor-pointer inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs hover:bg-accent">
                      <Upload className="h-3 w-3" /> {enviandoImg ? "Enviando..." : "Imagem"}
                    </Label>
                    <Input id="produto-imagem" type="file" accept="image/*" className="hidden" disabled={enviandoImg} onChange={enviarImagem} />
                    {form.imagem_url && (
                      <button type="button" className="text-xs text-destructive" onClick={() => setForm({ ...form, imagem_url: "" })}>Remover</button>
                    )}
                  </div>
                </div>
              )}
            </div>
            <div className="col-span-12 space-y-2">
              <Label>O produto pode pertencer a várias Tags</Label>
              <div className="max-h-40 overflow-y-auto rounded-md border bg-card/50 p-3 grid grid-cols-1 md:grid-cols-2 gap-2">
                {tags.length === 0 && (
                  <p className="text-sm text-muted-foreground col-span-full">Cadastre uma tag primeiro (menu Tags)</p>
                )}
                {tags.map((tag: any) => (
                  <label key={tag.id} className="flex items-center gap-2 cursor-pointer text-sm">
                    <input
                      type="checkbox"
                      className="h-4 w-4"
                      checked={form.tag_ids.includes(tag.id)}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          tag_ids: e.target.checked
                            ? [...form.tag_ids, tag.id]
                            : form.tag_ids.filter((id) => id !== tag.id),
                        })
                      }
                    />
                    {tag.nome}{tag.habilitada ? "" : " (desabilitada)"}
                  </label>
                ))}
              </div>
            </div>
            <div className="col-span-12 md:col-span-4 space-y-2">
              <Label>Categoria *</Label>
              <Select value={form.categoria_id} onValueChange={(v) => setForm({ ...form, categoria_id: v, subcategoria_id: "" })}>
                <SelectTrigger><SelectValue placeholder="Selecione uma categoria" /></SelectTrigger>
                <SelectContent>
                  {categorias.length === 0 && <div className="px-2 py-1.5 text-sm text-muted-foreground">Cadastre uma categoria primeiro</div>}
                  {categorias.map((c: any) => (
                    <SelectItem key={c.id} value={c.id}>
                      <span className="font-mono text-xs mr-2">{String(c.prefixo).padStart(2, "0")}</span>
                      {c.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="col-span-8 md:col-span-3 space-y-2">
              <Label>Subcategoria</Label>
              <Select
                value={form.subcategoria_id || "__none"}
                onValueChange={(v) => setForm({ ...form, subcategoria_id: v === "__none" ? "" : v })}
                disabled={!form.categoria_id}
              >
                <SelectTrigger><SelectValue placeholder="—" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none">— Nenhuma —</SelectItem>
                  {subcategorias.filter((s) => s.categoria_id === form.categoria_id).map((s) => (
                    <SelectItem key={s.id} value={s.id}>{s.nome}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="col-span-4 md:col-span-2 space-y-2">
              <Label>Unidade</Label>
              <Input value={form.unidade} onChange={(e) => setForm({ ...form, unidade: e.target.value.toUpperCase() })} />
            </div>
            <div className="col-span-12 md:col-span-3 space-y-2">
              <Label>Fornecedor</Label>
              <Select value={form.fornecedor_id} onValueChange={(v) => setForm({ ...form, fornecedor_id: v })}>
                <SelectTrigger><SelectValue placeholder="—" /></SelectTrigger>
                <SelectContent>
                  {fornecedores.map((f: any) => <SelectItem key={f.id} value={f.id}>{f.razao_social}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="col-span-6 md:col-span-3 space-y-2">
              <Label>Preço custo</Label>
              <CurrencyInput value={form.preco_custo} onChange={(n) => setForm({ ...form, preco_custo: String(n) })} />
            </div>
            <div className="col-span-6 md:col-span-3 space-y-2">
              <Label>Preço venda estoque</Label>
              <CurrencyInput value={form.preco_venda} onChange={(n) => setForm({ ...form, preco_venda: String(n) })} />
            </div>
            <div className="col-span-6 md:col-span-3 space-y-2">
              <Label>Preço Loja</Label>
              <CurrencyInput value={form.preco_loja} onChange={(n) => setForm({ ...form, preco_loja: String(n) })} />
            </div>
            <div className="col-span-6 md:col-span-3 space-y-2">
              <Label>NCM (NFC-e)</Label>
              <Input inputMode="numeric" maxLength={8} value={form.ncm} onChange={(e) => setForm({ ...form, ncm: e.target.value.replace(/\D/g, "") })} placeholder="22030000" />
            </div>
            <div className="col-span-6 md:col-span-3 space-y-2">
              <Label>CFOP (NFC-e)</Label>
              <Input inputMode="numeric" maxLength={4} value={form.cfop} onChange={(e) => setForm({ ...form, cfop: e.target.value.replace(/\D/g, "") })} />
            </div>
            <div className="col-span-12 md:col-span-3 space-y-2">
              {editId ? (
                <>
                  <Label>Estoque atual</Label>
                  <div className="flex items-center gap-2">
                    <span className="flex-1 text-sm font-medium">
                      {Number(produtos.find((x) => x.id === editId)?.estoque_atual ?? form.estoque_atual)} {form.unidade}
                    </span>
                    <Button type="button" size="sm" variant="outline" onClick={() => {
                      const p = produtos.find((x) => x.id === editId);
                      if (p) setAjustando(p);
                    }}>Ajustar estoque</Button>
                  </div>
                </>
              ) : (
                <>
                  <Label>Estoque inicial</Label>
                  <Input type="number" step="0.001" value={form.estoque_atual} onChange={(e) => setForm({ ...form, estoque_atual: e.target.value })} />
                </>
              )}
            </div>
            <div className="col-span-6 md:col-span-3 space-y-2">
              <Label>Estoque mínimo</Label>
              <Input type="number" step="0.001" value={form.estoque_minimo} onChange={(e) => setForm({ ...form, estoque_minimo: e.target.value })} />
            </div>
            <div className="col-span-12 flex flex-wrap gap-6 pt-1">
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" className="h-4 w-4" checked={form.mostrar_cardapio} onChange={(e) => setForm({ ...form, mostrar_cardapio: e.target.checked })} />
                <span className="text-sm font-medium">Cardápio</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" className="h-4 w-4" checked={form.mostrar_app} onChange={(e) => setForm({ ...form, mostrar_app: e.target.checked })} />
                <span className="text-sm font-medium">App</span>
              </label>
            </div>
            <div className="col-span-12 flex flex-wrap items-center gap-4 rounded-md border border-border p-3">
              <Button type="button" variant={form.vendas_pausada ? "destructive" : "outline"} aria-pressed={form.vendas_pausada} onClick={() => setForm({ ...form, vendas_pausada: !form.vendas_pausada })}>
                {form.vendas_pausada ? "Vendas Pausada (ativado)" : "Vendas Pausada"}
              </Button>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" className="h-4 w-4" checked={form.pausar_sem_estoque} onChange={(e) => setForm({ ...form, pausar_sem_estoque: e.target.checked })} />
                <span className="text-sm font-medium">Acionar automaticamente quando o estoque estiver zerado</span>
              </label>
              <p className="w-full text-xs text-muted-foreground">Com vendas pausadas, o produto não aparece no App.</p>
            </div>
            <div className="col-span-12 grid grid-cols-1 md:grid-cols-2 gap-2 text-sm text-muted-foreground">
              <div>
                Margem Estabelecimento:{" "}
                <strong className={margemDep >= 0 ? "text-success" : "text-destructive"}>
                  {formatCurrency(margemDep)} ({margemDepPct.toFixed(1)}%)
                </strong>
              </div>
              <div>
                Margem Loja:{" "}
                <strong className={margemLoja >= 0 ? "text-success" : "text-destructive"}>
                  {formatCurrency(margemLoja)} ({margemLojaPct.toFixed(1)}%)
                </strong>
              </div>
            </div>
            {/* Bloco 3: grupos de opções e embalagens, só gerente (RLS da 0066); gravam na hora. */}
            {podeImportar && depositoId && editId && (
              <>
                <ProdutoOpcoesSection produtoId={editId} depositoId={depositoId} />
                <ProdutoEmbalagensSection produtoId={editId} depositoId={depositoId} />
              </>
            )}
            {podeImportar && !editId && (
              <p className="col-span-12 text-xs text-muted-foreground">Salve o produto para ligar grupos de opções e embalagens.</p>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
            <Button onClick={save}>Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {ajustando && (
        <AjustarEstoqueDialog
          produto={{ id: ajustando.id, descricao: ajustando.descricao, estoque_atual: Number(ajustando.estoque_atual), unidade: ajustando.unidade }}
          onClose={() => setAjustando(null)}
        />
      )}
    </div>
  );
}
