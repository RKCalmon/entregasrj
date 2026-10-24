import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Card, CardContent } from "@/components/ui/card";
import { Plus, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";

export const Route = createFileRoute("/_authenticated/cargos")({
  head: () => ({ meta: [{ title: "Cargos — Entregas.net.br" }] }),
  component: CargosPage,
});

interface Cargo { id: string; nome: string; is_system: boolean }

function CargosPage() {
  const qc = useQueryClient();
  const { isAdminOrManager } = useAuth();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Cargo | null>(null);
  const [nome, setNome] = useState("");

  const { data: cargos = [], isLoading } = useQuery({
    queryKey: ["cargos"],
    queryFn: async () => {
      const { data, error } = await supabase.from("cargos").select("*").order("nome");
      if (error) throw error;
      return data as Cargo[];
    },
  });

  function startNew() {
    setEditing(null);
    setNome("");
    setOpen(true);
  }
  function startEdit(c: Cargo) {
    setEditing(c);
    setNome(c.nome);
    setOpen(true);
  }

  async function save() {
    if (!nome.trim()) return toast.error("Informe o nome do cargo");
    if (editing) {
      const { error } = await supabase.from("cargos").update({ nome }).eq("id", editing.id);
      if (error) return toast.error(error.message);
      toast.success("Cargo atualizado");
    } else {
      const { error } = await supabase.from("cargos").insert({ nome, is_system: false });
      if (error) return toast.error(error.message);
      toast.success("Cargo criado");
    }
    setOpen(false);
    qc.invalidateQueries({ queryKey: ["cargos"] });
  }

  async function remove(c: Cargo) {
    if (c.is_system) return toast.error("Cargos padrão não podem ser excluídos");
    if (!confirm(`Excluir o cargo "${c.nome}"?`)) return;
    const { error } = await supabase.from("cargos").delete().eq("id", c.id);
    if (error) return toast.error(error.message);
    toast.success("Cargo removido");
    qc.invalidateQueries({ queryKey: ["cargos"] });
  }

  return (
    <div>
      <PageHeader
        title="Cargos"
        description="Lista de cargos disponíveis. Diretores e Gerentes podem adicionar novos."
        actions={
          isAdminOrManager && (
            <Button onClick={startNew}><Plus className="h-4 w-4 mr-1" /> Novo cargo</Button>
          )
        }
      />

      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nome</TableHead>
                <TableHead>Tipo</TableHead>
                <TableHead className="w-32 text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && (
                <TableRow><TableCell colSpan={3} className="text-center text-muted-foreground">Carregando...</TableCell></TableRow>
              )}
              {!isLoading && cargos.length === 0 && (
                <TableRow><TableCell colSpan={3} className="text-center text-muted-foreground">Nenhum cargo cadastrado.</TableCell></TableRow>
              )}
              {cargos.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-medium">{c.nome}</TableCell>
                  <TableCell>
                    <span className={`text-xs px-2 py-0.5 rounded-full ${c.is_system ? "bg-secondary text-secondary-foreground" : "bg-accent text-accent-foreground"}`}>
                      {c.is_system ? "Padrão" : "Personalizado"}
                    </span>
                  </TableCell>
                  <TableCell className="text-right">
                    {isAdminOrManager && (
                      <div className="flex gap-1 justify-end">
                        <Button size="icon" variant="ghost" onClick={() => startEdit(c)}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        {!c.is_system && (
                          <Button size="icon" variant="ghost" onClick={() => remove(c)}>
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        )}
                      </div>
                    )}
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
            <DialogTitle>{editing ? "Editar cargo" : "Novo cargo"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <Label>Nome</Label>
            <Input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex: Supervisor" />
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
