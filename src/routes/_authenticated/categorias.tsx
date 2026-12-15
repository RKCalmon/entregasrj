import { createFileRoute } from "@tanstack/react-router";
import { Fragment } from "react";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Plus, Pencil, Trash2, ChevronDown, ChevronRight, ArrowUp, ArrowDown } from "lucide-react";
import { toast } from "sonner";
import { useDepositoAtual } from "@/hooks/useDepositoAtual";
import { caminhoDaImagemDaLoja } from "@/lib/imagens-loja";
import { gravarCategoria, moverCategoriaNoBanco } from "@/lib/categoria-gravacao";
import { moverCategoria, ordenarCategorias } from "@/lib/categorias-ordem";
import { useAuth } from "@/hooks/useAuth";

export const Route = createFileRoute("/_authenticated/categorias")({
  head: () => ({ meta: [{ title: "Categorias — Entregas.net.br" }] }),
  component: CategoriasPage,
});

interface Categoria { id: string; nome: string; prefixo: number; ordem?: number | null; imagem_url?: string | null; mostrar_cardapio?: boolean; mostrar_app?: boolean; imprime_cozinha?: boolean; }
interface Subcategoria { id: string; categoria_id: string; nome: string; }

function CategoriasPage() {
  const qc = useQueryClient();
  const { depositoId } = useDepositoAtual();
  // Mudar a ordem é de gerente/admin (categoria_mover confere no banco); a equipe não vê as setas.
  const { isAdminOrManager } = useAuth();
  const [movendo, setMovendo] = useState(false);
  const [open, setOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [nome, setNome] = useState("");
  const [prefixo, setPrefixo] = useState("");
  const [imagem, setImagem] = useState<string | null>(null);
  const [mostrarCardapio, setMostrarCardapio] = useState(true);
  const [mostrarApp, setMostrarApp] = useState(true);
  const [imprimeCozinha, setImprimeCozinha] = useState(false);
  const [enviando, setEnviando] = useState(false);
  async function enviarImagem(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    let path: string;
    try { path = caminhoDaImagemDaLoja(depositoId, "categorias", file.name); }
    catch (err) { return toast.error((err as Error).message); }
    setEnviando(true);
    const { error } = await supabase.storage.from("empresa").upload(path, file, { upsert: true });
    if (error) { setEnviando(false); return toast.error("Falha ao enviar a imagem: " + error.message); }
    const { data } = await supabase.storage.from("empresa").createSignedUrl(path, 60 * 60 * 24 * 365 * 10);
    setEnviando(false);
    if (data?.signedUrl) setImagem(data.signedUrl);
  }
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  // Subcategoria dialog
  const [subOpen, setSubOpen] = useState(false);
  const [subEditId, setSubEditId] = useState<string | null>(null);
  const [subCategoriaId, setSubCategoriaId] = useState<string>("");
  const [subNome, setSubNome] = useState("");

  const { data: categorias = [], isLoading } = useQuery({
    queryKey: ["categorias"],
    queryFn: async () => {
      // Ordem escolhida pela loja (0072); empate pelo nome.
      const { data, error } = await supabase.from("categorias").select("*").order("ordem").order("nome");
      if (error) throw error;
      return ordenarCategorias(data as Categoria[]);
    },
  });

  const { data: subs = [] } = useQuery({
    queryKey: ["subcategorias"],
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("subcategorias").select("*").order("nome");
      if (error) throw error;
      return (data ?? []) as Subcategoria[];
    },
  });

  function startNew() {
    setEditId(null); setNome(""); setImagem(null); setMostrarCardapio(true); setMostrarApp(true); setImprimeCozinha(false);
    const used = new Set(categorias.map((c) => c.prefixo));
    let next = 1; while (used.has(next) && next < 100) next++;
    setPrefixo(String(next)); setOpen(true);
  }
  function startEdit(c: Categoria) {
    setEditId(c.id); setNome(c.nome); setImagem(c.imagem_url ?? null); setMostrarCardapio(c.mostrar_cardapio !== false); setMostrarApp(c.mostrar_app !== false); setImprimeCozinha(!!c.imprime_cozinha); setPrefixo(String(c.prefixo)); setOpen(true);
  }
  async function save() {
    if (!nome.trim()) return toast.error("Nome obrigatório");
    const p = Number(prefixo);
    if (!p || p < 1 || p > 99) return toast.error("Prefixo deve ser entre 1 e 99");
    const payload = { nome: nome.trim(), prefixo: p, imagem_url: imagem, mostrar_cardapio: mostrarCardapio, mostrar_app: mostrarApp, imprime_cozinha: imprimeCozinha };
    // Exige a linha de volta: sem ela a RLS não deixou gravar (categoria-gravacao.ts).
    try {
      await gravarCategoria(payload, editId);
    } catch (e) {
      return toast.error(e instanceof Error ? e.message : "Não foi possível salvar a categoria.");
    }
    toast.success(editId ? "Categoria atualizada" : "Categoria cadastrada");
    setOpen(false);
    qc.invalidateQueries({ queryKey: ["categorias"] });
  }
  async function remove(c: Categoria) {
    if (!confirm(`Excluir categoria ${c.nome}? Subcategorias serão removidas.`)) return;
    const { error } = await supabase.from("categorias").delete().eq("id", c.id);
    if (error) return toast.error(error.message);
    toast.success("Removida");
    qc.invalidateQueries({ queryKey: ["categorias"] });
    qc.invalidateQueries({ queryKey: ["subcategorias"] });
  }

  function startNewSub(cat: Categoria) {
    setSubEditId(null); setSubCategoriaId(cat.id); setSubNome(""); setSubOpen(true);
  }
  function startEditSub(s: Subcategoria) {
    setSubEditId(s.id); setSubCategoriaId(s.categoria_id); setSubNome(s.nome); setSubOpen(true);
  }
  async function saveSub() {
    if (!subNome.trim()) return toast.error("Nome obrigatório");
    const payload = { nome: subNome.trim(), categoria_id: subCategoriaId };
    const { error } = subEditId
      ? await (supabase as any).from("subcategorias").update(payload).eq("id", subEditId)
      : await (supabase as any).from("subcategorias").insert(payload);
    if (error) return toast.error(error.message);
    toast.success(subEditId ? "Subcategoria atualizada" : "Subcategoria cadastrada");
    setSubOpen(false);
    qc.invalidateQueries({ queryKey: ["subcategorias"] });
  }
  async function removeSub(s: Subcategoria) {
    if (!confirm(`Excluir subcategoria ${s.nome}?`)) return;
    const { error } = await (supabase as any).from("subcategorias").delete().eq("id", s.id);
    if (error) return toast.error(error.message);
    toast.success("Removida");
    qc.invalidateQueries({ queryKey: ["subcategorias"] });
  }

  // Troca com a vizinha: mostra na hora e grava numa transação; se falhar, volta ao que o banco tem.
  async function mover(c: Categoria, subir: boolean) {
    const nova = moverCategoria(categorias, c.id, subir);
    if (!nova || movendo) return;
    setMovendo(true);
    await qc.cancelQueries({ queryKey: ["categorias"] });
    qc.setQueryData(["categorias"], nova);
    try {
      await moverCategoriaNoBanco(c.id, subir);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível mudar a ordem.");
    } finally {
      setMovendo(false);
      qc.invalidateQueries({ queryKey: ["categorias"] });
    }
  }

  function toggle(id: string) { setExpanded((e) => ({ ...e, [id]: !e[id] })); }
  const subsByCat = (id: string) => subs.filter((s) => s.categoria_id === id);
  const colunas = isAdminOrManager ? 5 : 4;

  return (
    <div>
      <PageHeader
        title="Categorias"
        description={"Cadastre as categorias e subcategorias dos produtos. O prefixo (2 dígitos) é usado para compor o código do produto."
          + (isAdminOrManager ? " Use as setas para mudar a ordem das categorias no cardápio e no app." : "")}
        actions={<Button onClick={startNew}><Plus className="h-4 w-4 mr-1" /> Nova categoria</Button>}
      />

      <Card>
        <CardContent className="p-0 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10 px-1 sm:px-4"></TableHead>
                {isAdminOrManager && <TableHead className="w-24 px-1">Ordem</TableHead>}
                <TableHead className="hidden w-24 sm:table-cell">Prefixo</TableHead>
                <TableHead className="px-2 sm:px-4">Nome</TableHead>
                <TableHead className="px-1 text-right sm:px-4">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && <TableRow><TableCell colSpan={colunas} className="text-center text-muted-foreground">Carregando...</TableCell></TableRow>}
              {!isLoading && categorias.length === 0 && <TableRow><TableCell colSpan={colunas} className="text-center text-muted-foreground">Nenhuma categoria.</TableCell></TableRow>}
              {categorias.map((c, i) => {
                const cSubs = subsByCat(c.id);
                const isOpen = !!expanded[c.id];
                return (
                  <Fragment key={c.id}>
                    <TableRow key={c.id}>
                      <TableCell className="px-1 sm:px-4">
                        <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => toggle(c.id)}>
                          {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                        </Button>
                      </TableCell>
                      {isAdminOrManager && (
                        <TableCell className="px-1">
                          <div className="flex">
                            <Button size="icon" variant="ghost" className="h-11 w-11" aria-label={`Subir ${c.nome}`}
                                    disabled={i === 0 || movendo} onClick={() => mover(c, true)}>
                              <ArrowUp className="h-4 w-4" />
                            </Button>
                            <Button size="icon" variant="ghost" className="h-11 w-11" aria-label={`Descer ${c.nome}`}
                                    disabled={i === categorias.length - 1 || movendo} onClick={() => mover(c, false)}>
                              <ArrowDown className="h-4 w-4" />
                            </Button>
                          </div>
                        </TableCell>
                      )}
                      <TableCell className="hidden font-mono sm:table-cell">{String(c.prefixo).padStart(2, "0")}</TableCell>
                      <TableCell className="px-2 font-medium sm:px-4">
                        <span className="mr-1 font-mono text-xs text-muted-foreground sm:hidden">{String(c.prefixo).padStart(2, "0")}</span>
                        {c.imagem_url && <img src={c.imagem_url} alt="" className="mr-2 inline-block h-8 w-8 rounded-full object-cover align-middle" />}
                        {c.nome}
                        {c.imprime_cozinha && <span className="mt-1 block w-fit rounded bg-muted px-1.5 py-0.5 text-xs sm:ml-2 sm:mt-0 sm:inline">Cozinha</span>}
                        {cSubs.length > 0 && <span className="block text-xs text-muted-foreground sm:ml-2 sm:inline">({cSubs.length} subcategoria{cSubs.length > 1 ? "s" : ""})</span>}
                      </TableCell>
                      <TableCell className="px-1 text-right sm:px-4">
                        <div className="flex justify-end sm:gap-1">
                          <Button size="sm" variant="outline" aria-label={`Nova subcategoria em ${c.nome}`} onClick={() => startNewSub(c)}>
                            <Plus className="h-3 w-3 sm:mr-1" /><span className="hidden sm:inline">Subcategoria</span>
                          </Button>
                          <Button size="icon" variant="ghost" onClick={() => startEdit(c)}><Pencil className="h-4 w-4" /></Button>
                          <Button size="icon" variant="ghost" onClick={() => remove(c)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
                        </div>
                      </TableCell>
                    </TableRow>
                    {isOpen && (
                      <TableRow key={c.id + "-subs"}>
                        <TableCell></TableCell>
                        <TableCell colSpan={colunas - 1} className="bg-muted/30">
                          {cSubs.length === 0 ? (
                            <p className="text-sm text-muted-foreground py-1">Nenhuma subcategoria cadastrada.</p>
                          ) : (
                            <ul className="divide-y">
                              {cSubs.map((s) => (
                                <li key={s.id} className="flex items-center justify-between py-1.5">
                                  <span className="text-sm">↳ {s.nome}</span>
                                  <div className="flex gap-1">
                                    <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => startEditSub(s)}><Pencil className="h-3.5 w-3.5" /></Button>
                                    <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => removeSub(s)}><Trash2 className="h-3.5 w-3.5 text-destructive" /></Button>
                                  </div>
                                </li>
                              ))}
                            </ul>
                          )}
                        </TableCell>
                      </TableRow>
                    )}
                  </Fragment>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editId ? "Editar categoria" : "Nova categoria"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-2">
              <Label>Nome *</Label>
              <Input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Refrigerante Lata, Cervejas Lata..." />
            </div>
            <div className="space-y-2">
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4" checked={mostrarCardapio} onChange={(e) => setMostrarCardapio(e.target.checked)} /> Mostrar no cardápio</label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4" checked={mostrarApp} onChange={(e) => setMostrarApp(e.target.checked)} /> Mostrar no app</label>
              <p className="text-xs text-muted-foreground">Desmarcada, a categoria e seus produtos ficam disponíveis só para venda no caixa/PDV.</p>
            </div>
            <div className="space-y-1">
              <label className="flex min-h-11 items-center gap-2 text-sm cursor-pointer"><input type="checkbox" className="h-4 w-4" checked={imprimeCozinha} onChange={(e) => setImprimeCozinha(e.target.checked)} /> Vai para a cozinha</label>
              <p className="text-xs text-muted-foreground">Os itens desta categoria saem na comanda da cozinha (pizza sim, cerveja não).</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="categoria-imagem">Imagem do cardápio</Label>
              <div className="flex items-center gap-3">
                <span className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-primary bg-muted">{imagem ? <img src={imagem} alt="Imagem da categoria" className="h-full w-full object-cover" /> : <span className="text-xl font-semibold text-primary">{nome.charAt(0).toUpperCase()}</span>}</span>
                <Input id="categoria-imagem" type="file" accept="image/*" onChange={enviarImagem} disabled={enviando} />
                {imagem && <Button type="button" variant="ghost" size="sm" onClick={() => setImagem(null)}>Remover</Button>}
              </div>
              <p className="text-xs text-muted-foreground">{enviando ? "Enviando imagem..." : "Aparece no círculo da categoria no cardápio."}</p>
            </div>
            <div className="space-y-2">
              <Label>Prefixo (01-99) *</Label>
              <Input type="number" min={1} max={99} value={prefixo} onChange={(e) => setPrefixo(e.target.value)} />
              <p className="text-xs text-muted-foreground">Os códigos dos produtos terão 4 dígitos: prefixo + sequência (ex: {String(Number(prefixo) || 0).padStart(2, "0")}01, {String(Number(prefixo) || 0).padStart(2, "0")}02...).</p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
            <Button onClick={save}>Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={subOpen} onOpenChange={setSubOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{subEditId ? "Editar subcategoria" : "Nova subcategoria"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-2">
              <Label>Categoria</Label>
              <Input value={categorias.find((c) => c.id === subCategoriaId)?.nome ?? ""} disabled />
            </div>
            <div className="space-y-2">
              <Label>Nome *</Label>
              <Input value={subNome} onChange={(e) => setSubNome(e.target.value)} placeholder="Longneck, 600ml, Lata..." autoFocus />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSubOpen(false)}>Cancelar</Button>
            <Button onClick={saveSub}>Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
