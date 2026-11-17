import { createFileRoute } from "@tanstack/react-router";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/tags")({
  head: () => ({ meta: [
    { title: "Tags — Entregas.net.br" },
    { name: "description", content: "Tags do catálogo e seleção de preços de venda estoque ou loja." },
    { property: "og:title", content: "Tags — Entregas.net.br" },
    { property: "og:description", content: "Gerencie as tags e o preço usado pelos produtos do catálogo." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: TagsPage,
});

interface Tag {
  id: string;
  nome: string;
  modo_preco: string;
  habilitada: boolean;
  ordem: number;
}

function TagsPage() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [nome, setNome] = useState("");
  const [modoPreco, setModoPreco] = useState<"deposito" | "loja">("deposito");

  const { data: tags = [], isLoading } = useQuery({
    queryKey: ["tags"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("tags")
        .select("id, nome, modo_preco, habilitada, ordem")
        .order("ordem")
        .order("nome");
      if (error) throw error;
      return (data ?? []) as Tag[];
    },
  });

  function startNew() {
    setEditId(null);
    setNome("");
    setModoPreco("deposito");
    setOpen(true);
  }
  function startEdit(t: Tag) {
    setEditId(t.id);
    setNome(t.nome);
    setModoPreco(t.modo_preco === "loja" ? "loja" : "deposito");
    setOpen(true);
  }

  async function save() {
    if (!nome.trim()) return toast.error("Nome obrigatório");
    const payload = { nome: nome.trim().toUpperCase(), modo_preco: modoPreco };
    const { error } = editId
      ? await supabase.from("tags").update(payload).eq("id", editId)
      : await supabase.from("tags").insert({ ...payload, ordem: tags.length + 1 });
    if (error) return toast.error(error.message);
    toast.success(editId ? "Tag atualizada" : "Tag cadastrada");
    setOpen(false);
    qc.invalidateQueries({ queryKey: ["tags"] });
  }

  async function toggleHabilitada(t: Tag) {
    const { error } = await supabase.from("tags").update({ habilitada: !t.habilitada }).eq("id", t.id);
    if (error) return toast.error(error.message);
    toast.success(t.habilitada ? "Tag desabilitada" : "Tag habilitada");
    qc.invalidateQueries({ queryKey: ["tags"] });
  }

  async function remove(t: Tag) {
    if (!confirm(`Excluir a tag ${t.nome}?`)) return;
    const { error } = await supabase.from("tags").delete().eq("id", t.id);
    if (error) return toast.error(error.message);
    toast.success("Removida");
    qc.invalidateQueries({ queryKey: ["tags"] });
  }

  return (
    <div>
      <PageHeader
        title="Tags"
        description="As tags habilitadas aparecem como botões na tela &quot;Fazer pedido&quot; do app do cliente."
        actions={<Button onClick={startNew}><Plus className="h-4 w-4 mr-1" /> Nova Tag</Button>}
      />

      <Card>
        <CardContent className="p-0 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nome</TableHead>
                <TableHead>Preço usado</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && <TableRow><TableCell colSpan={4} className="text-center text-muted-foreground">Carregando...</TableCell></TableRow>}
              {!isLoading && tags.length === 0 && <TableRow><TableCell colSpan={4} className="text-center text-muted-foreground">Nenhuma tag cadastrada.</TableCell></TableRow>}
              {tags.map((t) => (
                <TableRow key={t.id}>
                  <TableCell className="font-medium">{t.nome}</TableCell>
                  <TableCell>{t.modo_preco === "loja" ? "Venda Loja" : "Venda Estoque"}</TableCell>
                  <TableCell>
                    <Button
                      size="sm"
                      variant={t.habilitada ? "default" : "outline"}
                      onClick={() => toggleHabilitada(t)}
                    >
                      {t.habilitada ? "Habilitada" : "Desabilitada"}
                    </Button>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button size="icon" variant="ghost" onClick={() => startEdit(t)}><Pencil className="h-4 w-4" /></Button>
                      <Button size="icon" variant="ghost" onClick={() => remove(t)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editId ? "Editar tag" : "Nova tag"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-2">
              <Label>Nome *</Label>
              <Input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex: PROMOÇÃO DO DIA" autoFocus />
            </div>
            <div className="space-y-2">
              <Label>Preço usado nos produtos</Label>
              <Select value={modoPreco} onValueChange={(v) => setModoPreco(v as "deposito" | "loja")}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="deposito">Venda Estoque</SelectItem>
                  <SelectItem value="loja">Venda Loja</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Quando o cliente tocar nessa tag no app, os produtos serão cobrados por esse preço.
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
            <Button onClick={save}>Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
