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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MSG_SEM_PERMISSAO, ROTULO_NIVEL, niveisDeCargoOferecidos, nivelDe, type Nivel } from "@/lib/acesso.shared";

/** Erro do banco em português: o gatilho R13 (cargo admin) recusa com 42501. */
function mensagemDeErro(error: { code?: string; message: string }) {
  return error.code === "42501" ? MSG_SEM_PERMISSAO : error.message;
}

export const Route = createFileRoute("/_authenticated/cargos")({
  head: () => ({ meta: [{ title: "Cargos — Entregas.net.br" }] }),
  component: CargosPage,
});

interface Cargo { id: string; nome: string; is_system: boolean; nivel: Nivel | null }

function CargosPage() {
  const qc = useQueryClient();
  const { isAdminOrManager, nivel: meuNivel, isMaster } = useAuth();
  // "Admin" só para admin da loja ou Master: com gerente o gatilho do banco recusaria.
  const niveisOferecidos = niveisDeCargoOferecidos(meuNivel, isMaster);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Cargo | null>(null);
  const [nome, setNome] = useState("");
  const [nivel, setNivel] = useState<Nivel>("equipe");

  const { data: cargos = [], isLoading } = useQuery({
    queryKey: ["cargos"],
    queryFn: async () => {
      const { data, error } = await supabase.from("cargos").select("*").order("nome");
      if (error) throw error;
      // TODO(tipos do Lovable): cargos.nivel (0049) entra nos tipos gerados na regeneração.
      return (data ?? []).map((c) => ({ ...c, nivel: nivelDe((c as { nivel?: unknown }).nivel) })) as Cargo[];
    },
  });

  function startNew() {
    setEditing(null);
    setNome("");
    setNivel("equipe");
    setOpen(true);
  }
  function startEdit(c: Cargo) {
    setEditing(c);
    setNome(c.nome);
    setNivel(c.nivel ?? "equipe");
    setOpen(true);
  }

  async function save() {
    if (!nome.trim()) return toast.error("Informe o nome do cargo");
    // Gerente não mexe em cargo admin: o nível fica como está (o gatilho recusaria).
    const nivelGravado = nivelBloqueado ? editing?.nivel ?? nivel : nivel;
    if (editing) {
      const { data, error } = await supabase.from("cargos").update({ nome, nivel: nivelGravado } as never).eq("id", editing.id).select("id");
      if (error) return toast.error(mensagemDeErro(error));
      if (!data?.length) return toast.error(MSG_SEM_PERMISSAO);
      toast.success("Cargo atualizado");
    } else {
      const { data, error } = await supabase.from("cargos").insert({ nome, is_system: false, nivel: nivelGravado } as never).select("id");
      if (error) return toast.error(mensagemDeErro(error));
      if (!data?.length) return toast.error(MSG_SEM_PERMISSAO);
      toast.success("Cargo criado");
    }
    setOpen(false);
    qc.invalidateQueries({ queryKey: ["cargos"] });
  }

  async function remove(c: Cargo) {
    if (c.is_system) return toast.error("Cargos padrão não podem ser excluídos");
    if (!confirm(`Excluir o cargo "${c.nome}"?`)) return;
    const { data, error } = await supabase.from("cargos").delete().eq("id", c.id).select("id");
    if (error) return toast.error(mensagemDeErro(error));
    if (!data?.length) return toast.error(MSG_SEM_PERMISSAO);
    toast.success("Cargo removido");
    qc.invalidateQueries({ queryKey: ["cargos"] });
  }

  // Cargo admin editado por quem não pode dar o nível admin: o campo fica travado.
  const nivelBloqueado = !!editing && editing.nivel === "admin" && !niveisOferecidos.includes("admin");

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
                <TableHead>Nível de acesso</TableHead>
                <TableHead>Tipo</TableHead>
                <TableHead className="w-32 text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && (
                <TableRow><TableCell colSpan={4} className="text-center text-muted-foreground">Carregando...</TableCell></TableRow>
              )}
              {!isLoading && cargos.length === 0 && (
                <TableRow><TableCell colSpan={4} className="text-center text-muted-foreground">Nenhum cargo cadastrado.</TableCell></TableRow>
              )}
              {cargos.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-medium">{c.nome}</TableCell>
                  <TableCell>{c.nivel ? ROTULO_NIVEL[c.nivel] : "—"}</TableCell>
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
          <div className="space-y-2">
            <Label>Nível de acesso</Label>
            <Select value={nivel} onValueChange={(v) => setNivel(v as Nivel)} disabled={nivelBloqueado}>
              <SelectTrigger aria-label="Nível de acesso"><SelectValue /></SelectTrigger>
              <SelectContent>
                {(nivelBloqueado ? (["admin"] as Nivel[]) : niveisOferecidos).map((n) => (
                  <SelectItem key={n} value={n}>{ROTULO_NIVEL[n]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {nivelBloqueado && <p className="text-xs text-muted-foreground">Só o diretor da loja altera o nível de um cargo Admin.</p>}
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
