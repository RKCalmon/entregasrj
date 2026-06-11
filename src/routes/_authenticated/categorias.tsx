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
import { Plus, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/categorias")({
  head: () => ({ meta: [{ title: "Categorias — Gestão Total" }] }),
  component: CategoriasPage,
});

interface Categoria {
  id: string;
  nome: string;
  prefixo: number;
}

function CategoriasPage() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [nome, setNome] = useState("");
  const [prefixo, setPrefixo] = useState("");

  const { data: categorias = [], isLoading } = useQuery({
    queryKey: ["categorias"],
    queryFn: async () => {
      const { data, error } = await supabase.from("categorias").select("*").order("prefixo");
      if (error) throw error;
      return data as Categoria[];
    },
  });

  function startNew() {
    setEditId(null);
    setNome("");
    const used = new Set(categorias.map((c) => c.prefixo));
    let next = 1;
    while (used.has(next) && next < 100) next++;
    setPrefixo(String(next));
    setOpen(true);
  }

  function startEdit(c: Categoria) {
    setEditId(c.id);
    setNome(c.nome);
    setPrefixo(String(c.prefixo));
    setOpen(true);
  }

  async function save() {
    if (!nome.trim()) return toast.error("Nome obrigatório");
    const p = Number(prefixo);
    if (!p || p < 1 || p > 99) return toast.error("Prefixo deve ser entre 1 e 99");
    const payload = { nome: nome.trim(), prefixo: p };
    const { error } = editId
      ? await supabase.from("categorias").update(payload).eq("id", editId)
      : await supabase.from("categorias").insert(payload);
    if (error) return toast.error(error.message);
    toast.success(editId ? "Categoria atualizada" : "Categoria cadastrada");
    setOpen(false);
    qc.invalidateQueries({ queryKey: ["categorias"] });
  }

  async function remove(c: Categoria) {
    if (!confirm(`Excluir categoria ${c.nome}?`)) return;
    const { error } = await supabase.from("categorias").delete().eq("id", c.id);
    if (error) return toast.error(error.message);
    toast.success("Removida");
    qc.invalidateQueries({ queryKey: ["categorias"] });
  }

  return (
    <div>
      <PageHeader
        title="Categorias"
        description="Cadastre as categorias dos produtos. O prefixo (2 dígitos) é usado para compor o código do produto."
        actions={<Button onClick={startNew}><Plus className="h-4 w-4 mr-1" /> Nova categoria</Button>}
      />

      <Card>
        <CardContent className="p-0 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-24">Prefixo</TableHead>
                <TableHead>Nome</TableHead>
                <TableHead className="text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && <TableRow><TableCell colSpan={3} className="text-center text-muted-foreground">Carregando...</TableCell></TableRow>}
              {!isLoading && categorias.length === 0 && <TableRow><TableCell colSpan={3} className="text-center text-muted-foreground">Nenhuma categoria.</TableCell></TableRow>}
              {categorias.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-mono">{String(c.prefixo).padStart(2, "0")}</TableCell>
                  <TableCell className="font-medium">{c.nome}</TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button size="icon" variant="ghost" onClick={() => startEdit(c)}><Pencil className="h-4 w-4" /></Button>
                      <Button size="icon" variant="ghost" onClick={() => remove(c)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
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
            <DialogTitle>{editId ? "Editar categoria" : "Nova categoria"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-2">
              <Label>Nome *</Label>
              <Input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Refrigerante Lata, Cervejas Lata..." />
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
    </div>
  );
}
