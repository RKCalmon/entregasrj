import { DocumentoInput } from "@/components/DocumentoInput";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Pencil, Trash2, Search, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { EnderecoFields, emptyEndereco, type EnderecoData } from "@/components/EnderecoFields";
import { formatCNPJ, formatCPF, formatPhone, isValidCNPJ, isValidCPF, onlyDigits } from "@/lib/validators";
import { findDuplicates } from "@/lib/duplicateCheck";
import { useDuplicateConfirm } from "@/components/DuplicateConfirm";
import { buscarCNPJ } from "@/lib/api/brasil";

export const Route = createFileRoute("/_authenticated/fornecedores")({
  head: () => ({ meta: [{ title: "Fornecedores — Entregas.net.br" }] }),
  component: FornecedoresPage,
});

interface Fornecedor {
  id: string;
  tipo: string;
  razao_social: string;
  nome_fantasia: string | null;
  cnpj_cpf: string | null;
  telefone: string | null;
  cidade: string | null;
  ativo: boolean;
}

const empty = {
  tipo: "PJ", razao_social: "", nome_fantasia: "", cnpj_cpf: "",
  inscricao_estadual: "", telefone: "", whatsapp: "", email: "",
  contato_nome: "", observacoes: "", ativo: true, ...emptyEndereco,
};

function FornecedoresPage() {
  const qc = useQueryClient();
  const dupConfirm = useDuplicateConfirm();
  const [open, setOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState({ ...empty });
  const [search, setSearch] = useState("");
  const [loadingCnpj, setLoadingCnpj] = useState(false);

  const { data: fornecedores = [], isLoading } = useQuery({
    queryKey: ["fornecedores"],
    queryFn: async () => {
      const { data, error } = await supabase.from("fornecedores").select("*").order("razao_social");
      if (error) throw error;
      return data as Fornecedor[];
    },
  });

  const filtered = fornecedores.filter((f) =>
    [f.razao_social, f.nome_fantasia ?? "", f.cnpj_cpf ?? ""].some((v) => v.toLowerCase().includes(search.toLowerCase())),
  );

  function startNew() { setEditId(null); setForm({ ...empty }); setOpen(true); }

  async function startEdit(f: Fornecedor) {
    const { data } = await supabase.from("fornecedores").select("*").eq("id", f.id).single();
    if (!data) return;
    setEditId(f.id);
    setForm({
      tipo: data.tipo,
      razao_social: data.razao_social,
      nome_fantasia: data.nome_fantasia ?? "",
      cnpj_cpf: data.cnpj_cpf ? (data.tipo === "PJ" ? formatCNPJ(data.cnpj_cpf) : formatCPF(data.cnpj_cpf)) : "",
      inscricao_estadual: data.inscricao_estadual ?? "",
      telefone: data.telefone ?? "",
      whatsapp: data.whatsapp ?? "",
      email: data.email ?? "",
      contato_nome: data.contato_nome ?? "",
      observacoes: data.observacoes ?? "",
      ativo: data.ativo,
      cep: data.cep ?? "",
      logradouro: data.logradouro ?? "",
      numero: data.numero ?? "",
      complemento: data.complemento ?? "",
      bairro: data.bairro ?? "",
      cidade: data.cidade ?? "",
      uf: data.uf ?? "",
    });
    setOpen(true);
  }

  async function handleCnpjBlur() {
    if (form.tipo !== "PJ") return;
    if (!isValidCNPJ(form.cnpj_cpf)) return;
    setLoadingCnpj(true);
    const d = await buscarCNPJ(form.cnpj_cpf);
    setLoadingCnpj(false);
    if (!d) {
      toast.warning("Não foi possível buscar dados do CNPJ");
      return;
    }
    setForm((f) => ({
      ...f,
      razao_social: d.razao_social || f.razao_social,
      nome_fantasia: d.nome_fantasia || f.nome_fantasia,
      email: d.email || f.email,
      telefone: d.telefone || f.telefone,
      cep: d.cep || f.cep,
      logradouro: d.logradouro || f.logradouro,
      numero: d.numero || f.numero,
      bairro: d.bairro || f.bairro,
      cidade: d.cidade || f.cidade,
      uf: d.uf || f.uf,
    }));
    toast.success("Dados do CNPJ preenchidos");
  }

  async function save() {
    if (!form.razao_social.trim()) return toast.error(form.tipo === "PJ" ? "Razão social obrigatória" : "Nome obrigatório");
    if (form.cnpj_cpf) {
      const ok = form.tipo === "PJ" ? isValidCNPJ(form.cnpj_cpf) : isValidCPF(form.cnpj_cpf);
      if (!ok) return toast.error(form.tipo === "PJ" ? "CNPJ inválido" : "CPF inválido");
    }

    const dups = await findDuplicates({
      cpfCnpj: form.cnpj_cpf,
      telefone: form.telefone,
      whatsapp: form.whatsapp,
      excludeFornecedorId: editId ?? undefined,
    });
    if (!(await dupConfirm.confirm(dups))) return;


    const payload: any = {
      tipo: form.tipo,
      razao_social: form.razao_social,
      nome_fantasia: form.nome_fantasia || null,
      cnpj_cpf: form.cnpj_cpf ? onlyDigits(form.cnpj_cpf) : null,
      inscricao_estadual: form.inscricao_estadual || null,
      telefone: onlyDigits(form.telefone) || null,
      whatsapp: onlyDigits(form.whatsapp) || null,
      email: form.email || null,
      contato_nome: form.contato_nome || null,
      observacoes: form.observacoes || null,
      ativo: form.ativo,
      cep: onlyDigits(form.cep) || null,
      logradouro: form.logradouro || null,
      numero: form.numero || null,
      complemento: form.complemento || null,
      bairro: form.bairro || null,
      cidade: form.cidade || null,
      uf: form.uf || null,
    };

    const { error } = editId
      ? await supabase.from("fornecedores").update(payload).eq("id", editId)
      : await supabase.from("fornecedores").insert(payload);

    if (error) return toast.error(error.message);
    toast.success(editId ? "Fornecedor atualizado" : "Fornecedor cadastrado");
    setOpen(false);
    qc.invalidateQueries({ queryKey: ["fornecedores"] });
  }

  async function remove(f: Fornecedor) {
    if (!confirm(`Excluir ${f.razao_social}?`)) return;
    const { error } = await supabase.from("fornecedores").delete().eq("id", f.id);
    if (error) return toast.error(error.message);
    toast.success("Removido");
    qc.invalidateQueries({ queryKey: ["fornecedores"] });
  }

  const endereco: EnderecoData = {
    cep: form.cep, logradouro: form.logradouro, numero: form.numero,
    complemento: form.complemento, bairro: form.bairro, cidade: form.cidade, uf: form.uf,
  };

  return (
    <div>
      <PageHeader
        title="Fornecedores"
        description="Cadastro de fornecedores. Para PJ, digite o CNPJ e os dados são preenchidos automaticamente."
        actions={<Button onClick={startNew}><Plus className="h-4 w-4 mr-1" /> Novo fornecedor</Button>}
      />

      <div className="relative mb-3 max-w-sm">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input className="pl-9" placeholder="Buscar..." value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      <Card>
        <CardContent className="p-0 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Razão social / Nome</TableHead>
                <TableHead>Tipo</TableHead>
                <TableHead>CNPJ / CPF</TableHead>
                <TableHead>Telefone</TableHead>
                <TableHead>Cidade</TableHead>
                <TableHead className="text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">Carregando...</TableCell></TableRow>}
              {!isLoading && filtered.length === 0 && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">Nenhum fornecedor.</TableCell></TableRow>}
              {filtered.map((f) => (
                <TableRow key={f.id}>
                  <TableCell className="font-medium">{f.razao_social}{f.nome_fantasia && <span className="text-muted-foreground text-xs block">{f.nome_fantasia}</span>}</TableCell>
                  <TableCell><span className="text-xs px-2 py-0.5 rounded-full bg-secondary text-secondary-foreground">{f.tipo}</span></TableCell>
                  <TableCell className="font-mono text-xs">{f.cnpj_cpf ? (f.tipo === "PJ" ? formatCNPJ(f.cnpj_cpf) : formatCPF(f.cnpj_cpf)) : "-"}</TableCell>
                  <TableCell>{f.telefone ? formatPhone(f.telefone) : "-"}</TableCell>
                  <TableCell>{f.cidade ?? "-"}</TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button size="icon" variant="ghost" onClick={() => startEdit(f)}><Pencil className="h-4 w-4" /></Button>
                      <Button size="icon" variant="ghost" onClick={() => remove(f)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editId ? "Editar fornecedor" : "Novo fornecedor"}</DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            <div className="grid grid-cols-12 gap-3">
              <div className="col-span-6 md:col-span-2 space-y-2">
                <Label>Tipo</Label>
                <Select value={form.tipo} onValueChange={(v) => setForm({ ...form, tipo: v, cnpj_cpf: "" })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="PJ">PJ</SelectItem>
                    <SelectItem value="PF">PF</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="col-span-6 md:col-span-4 space-y-2">
                <Label>{form.tipo === "PJ" ? "CNPJ" : "CPF"}</Label>
                <div className="relative">
                  <DocumentoInput
                    kind={form.tipo === "PJ" ? "cnpj" : "cpf"}
                    value={form.cnpj_cpf}
                    onChange={(e) => setForm({ ...form, cnpj_cpf: form.tipo === "PJ" ? formatCNPJ(e.target.value) : formatCPF(e.target.value) })}
                    onBlur={handleCnpjBlur}
                    placeholder={form.tipo === "PJ" ? "00.000.000/0000-00" : "000.000.000-00"}
                  />
                  {loadingCnpj && <Loader2 className="absolute right-8 top-[14px] h-4 w-4 animate-spin text-muted-foreground" />}
                </div>
              </div>
              <div className="col-span-12 md:col-span-6 space-y-2">
                <Label>{form.tipo === "PJ" ? "Razão social *" : "Nome *"}</Label>
                <Input value={form.razao_social} onChange={(e) => setForm({ ...form, razao_social: e.target.value })} />
              </div>
              {form.tipo === "PJ" && (
                <>
                  <div className="col-span-12 md:col-span-6 space-y-2">
                    <Label>Nome fantasia</Label>
                    <Input value={form.nome_fantasia} onChange={(e) => setForm({ ...form, nome_fantasia: e.target.value })} />
                  </div>
                  <div className="col-span-12 md:col-span-6 space-y-2">
                    <Label>Inscrição estadual</Label>
                    <Input value={form.inscricao_estadual} onChange={(e) => setForm({ ...form, inscricao_estadual: e.target.value })} />
                  </div>
                </>
              )}
              <div className="col-span-12 md:col-span-4 space-y-2">
                <Label>Contato</Label>
                <Input value={form.contato_nome} onChange={(e) => setForm({ ...form, contato_nome: e.target.value })} />
              </div>
              <div className="col-span-6 md:col-span-4 space-y-2">
                <Label>Telefone</Label>
                <Input value={formatPhone(form.telefone)} onChange={(e) => setForm({ ...form, telefone: e.target.value })} />
              </div>
              <div className="col-span-6 md:col-span-4 space-y-2">
                <Label>WhatsApp</Label>
                <Input value={formatPhone(form.whatsapp)} onChange={(e) => setForm({ ...form, whatsapp: e.target.value })} />
              </div>
              <div className="col-span-12 space-y-2">
                <Label>E-mail</Label>
                <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              </div>
            </div>

            <div>
              <h3 className="text-sm font-semibold mb-2">Endereço</h3>
              <EnderecoFields value={endereco} onChange={(v) => setForm({ ...form, ...v })} />
            </div>

            <div className="space-y-2">
              <Label>Observações</Label>
              <Textarea value={form.observacoes} onChange={(e) => setForm({ ...form, observacoes: e.target.value })} />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
            <Button onClick={save}>Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {dupConfirm.Dialog}
    </div>
  );
}
