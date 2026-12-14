import { appMessage } from "@/components/AppMessage";
import { DocumentoInput } from "@/components/DocumentoInput";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Pencil, Trash2, Search, KeyRound } from "lucide-react";
import { toast } from "sonner";
import { EnderecoFields, emptyEndereco, type EnderecoData } from "@/components/EnderecoFields";
import { formatCPF, formatPhone, isValidCPF, onlyDigits } from "@/lib/validators";
import { findDuplicates } from "@/lib/duplicateCheck";
import { useDuplicateConfirm } from "@/components/DuplicateConfirm";
import { useAuth } from "@/hooks/useAuth";
import { useServerFn } from "@tanstack/react-start";
import { AdicionarCelularAoAcesso } from "@/components/AdicionarCelularAoAcesso";
import { criarUsuarioAuth, resetarSenhaUsuario, excluirUsuarioCompleto, editarCadastroSistema } from "@/lib/usuarios.functions";
import { atualizarTelefone } from '@/lib/cadastro-contatos.shared';

export const Route = createFileRoute("/_authenticated/equipe")({
  head: () => ({ meta: [{ title: "Equipe — Entregas.net.br" },
    { name: 'description', content: 'Cadastro e contatos da equipe de cada estabelecimento.' },
    { property: 'og:title', content: 'Equipe — Entregas.net.br' },
    { property: 'og:description', content: 'Gerencie os cadastros e acessos da equipe.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' },
  ] }),
  component: EquipePage,
});

interface Func {
  id: string;
  nome: string;
  cpf: string;
  telefone: string | null;
  whatsapp: string | null;
  email: string | null;
  cargo_id: string | null;
  cargos?: { nome: string } | null;
  ativo: boolean;
}

const empty = {
  nome: "",
  cpf: "",
  telefone: "",
  whatsapp: "",
  email: "",
  cargo_id: "",
  ativo: true,
  ...emptyEndereco,
};

function EquipePage() {
  const qc = useQueryClient();
  const { isAdminOrManager, isCaixa, canRegister } = useAuth();
  const criarAuth = useServerFn(criarUsuarioAuth);
  const resetSenha = useServerFn(resetarSenhaUsuario);
  const excluirCompleto = useServerFn(excluirUsuarioCompleto);
  const editarCadastro = useServerFn(editarCadastroSistema);
  const dupConfirm = useDuplicateConfirm();
  const [open, setOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  // Cadastro aberto na edição já ligado a uma conta (mostra "Adicionar celular ao acesso").
  const [contaLigada, setContaLigada] = useState(false);
  const [form, setForm] = useState({ ...empty });
  const [search, setSearch] = useState("");

  const { data: funcionarios = [], isLoading } = useQuery({
    queryKey: ["funcionarios"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("funcionarios")
        .select("*, cargos(nome)")
        .order("nome");
      if (error) throw error;
      return data as Func[];
    },
  });

  const { data: cargos = [] } = useQuery({
    queryKey: ["cargos"],
    queryFn: async () => {
      const { data } = await supabase.from("cargos").select("id, nome").order("nome");
      return data ?? [];
    },
  });

  const cargosVisiveis = isCaixa && !isAdminOrManager
    ? (cargos as any[]).filter((c) => !["diretor", "gerente"].includes((c.nome ?? "").toLowerCase()))
    : (cargos as any[]);

  const filtered = funcionarios.filter((f) =>
    [f.nome, f.cpf, f.email ?? ""].some((v) => v.toLowerCase().includes(search.toLowerCase())),
  );

  function startNew() {
    setEditId(null);
    setContaLigada(false);
    setForm({ ...empty });
    setOpen(true);
  }

  async function startEdit(f: Func) {
    const { data } = await supabase.from("funcionarios").select("*").eq("id", f.id).single();
    if (!data) return;
    setEditId(f.id);
    setContaLigada(!!data.user_id && data.ativo === true);
    setForm({
      nome: data.nome,
      cpf: formatCPF(data.cpf ?? ""),
      telefone: data.telefone ?? "",
      whatsapp: data.whatsapp ?? "",
      email: data.email ?? "",
      cargo_id: data.cargo_id ?? "",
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

  async function save() {
    if (!form.nome.trim()) return toast.error("Nome é obrigatório");
    if (!isValidCPF(form.cpf)) return toast.error("CPF inválido");

    const dups = await findDuplicates({
      cpfCnpj: form.cpf,
      telefone: form.telefone,
      whatsapp: form.whatsapp,
      excludeFuncionarioId: editId ?? undefined,
    });
    if (!(await dupConfirm.confirm(dups))) return;

    const payload = {
      nome: form.nome,
      cpf: onlyDigits(form.cpf),
      telefone: onlyDigits(form.telefone) || null,
      whatsapp: onlyDigits(form.whatsapp) || null,
      email: form.email || null,
      cargo_id: form.cargo_id || null,
      ativo: form.ativo,
      cep: onlyDigits(form.cep) || null,
      logradouro: form.logradouro || null,
      numero: form.numero || null,
      complemento: form.complemento || null,
      bairro: form.bairro || null,
      cidade: form.cidade || null,
      uf: form.uf || null,
    };

    try {
      if (editId) await editarCadastro({ data: { id: editId, tabela: 'funcionarios', dados: payload } });
      else {
        const { error } = await supabase.from('funcionarios').insert(payload);
        if (error) throw error;
      }
    } catch (error: any) { return toast.error(error.message); }

    if (!editId) {
      try {
        const acesso = await criarAuth({ data: { cpf: payload.cpf, telefone: payload.telefone || undefined, nome: payload.nome, role: "staff" } });
        appMessage.success(acesso.senhaProvisoria
          ? `Cadastro realizado. Senha provisória: ${acesso.senhaProvisoria} — informe ao usuário; a troca é obrigatória no primeiro acesso.`
          : "Cadastro realizado. O usuário já possui conta: mantenha a senha atual.");
      } catch (e: any) {
        toast.warning(`Funcionário cadastrado, mas conta de acesso falhou: ${e.message}`);
      }
    } else {
      toast.success("Funcionário atualizado");
    }
    setOpen(false);
    qc.invalidateQueries({ queryKey: ["funcionarios"] });
  }

  async function reset(f: Func) {
    if (!confirm(`Resetar senha de ${f.nome} com uma senha provisória individual?`)) return;
    try {
      const resultado = await resetSenha({ data: { cpf: f.cpf } });
      appMessage.success(`Senha provisória: ${resultado.senhaProvisoria} — informe ao usuário; a troca é obrigatória no primeiro acesso.`);
    } catch (e: any) {
      toast.error(e.message);
    }
  }

  async function remove(f: Func) {
    if (!confirm(`Excluir ${f.nome}? Isso removerá todo o histórico e a conta de acesso.`)) return;
    try {
      await excluirCompleto({ data: { funcionarioId: f.id, cpf: f.cpf || undefined } });
      toast.success("Cadastro removido completamente");
      qc.invalidateQueries({ queryKey: ["funcionarios"] });
    } catch (e: any) {
      toast.error(e.message);
    }
  }

  const endereco: EnderecoData = {
    cep: form.cep, logradouro: form.logradouro, numero: form.numero,
    complemento: form.complemento, bairro: form.bairro, cidade: form.cidade, uf: form.uf,
  };

  return (
    <div>
      <PageHeader
        title="Equipe"
        description="Cadastro de funcionários com cargo, contato e endereço."
        actions={
          canRegister && (
            <Button onClick={startNew}><Plus className="h-4 w-4 mr-1" /> Novo funcionário</Button>
          )
        }
      />

      <div className="relative mb-3 max-w-sm">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input className="pl-9" placeholder="Buscar por nome, CPF ou e-mail..." value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      <Card>
        <CardContent className="p-0 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nome</TableHead>
                <TableHead>CPF</TableHead>
                <TableHead>Cargo</TableHead>
                <TableHead>Telefone</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">Carregando...</TableCell></TableRow>}
              {!isLoading && filtered.length === 0 && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">Nenhum funcionário cadastrado.</TableCell></TableRow>}
              {filtered.map((f) => (
                <TableRow key={f.id}>
                  <TableCell className="font-medium">{f.nome}</TableCell>
                  <TableCell className="font-mono text-xs">{formatCPF(f.cpf)}</TableCell>
                  <TableCell>{f.cargos?.nome ?? "-"}</TableCell>
                  <TableCell>{f.telefone ? formatPhone(f.telefone) : "-"}</TableCell>
                  <TableCell>
                    <span className={`text-xs px-2 py-0.5 rounded-full ${f.ativo ? "bg-success/15 text-success" : "bg-muted text-muted-foreground"}`}>
                      {f.ativo ? "Ativo" : "Inativo"}
                    </span>
                  </TableCell>
                  <TableCell className="text-right">
                    {isAdminOrManager && (
                      <div className="flex justify-end gap-1">
                        <Button size="icon" variant="ghost" onClick={() => startEdit(f)}><Pencil className="h-4 w-4" /></Button>
                        <Button size="icon" variant="ghost" title="Redefinir senha provisória" onClick={() => reset(f)}>
                          <KeyRound className="h-4 w-4 text-warning" />
                        </Button>
                        <Button size="icon" variant="ghost" onClick={() => remove(f)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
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
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editId ? "Editar funcionário" : "Novo funcionário"}</DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            <div className="grid grid-cols-12 gap-3">
              <div className="col-span-12 md:col-span-6 space-y-2">
                <Label>Nome completo *</Label>
                <Input value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} />
              </div>
              <div className="col-span-6 md:col-span-3 space-y-2">
                <Label>CPF *</Label>
                <DocumentoInput kind="cpf" required value={form.cpf} onChange={(e) => setForm({ ...form, cpf: formatCPF(e.target.value) })} placeholder="000.000.000-00" />
              </div>
              <div className="col-span-6 md:col-span-3 space-y-2">
                <Label>Cargo</Label>
                <Select value={form.cargo_id} onValueChange={(v) => setForm({ ...form, cargo_id: v })}>
                  <SelectTrigger><SelectValue placeholder="Selecione" /></SelectTrigger>
                  <SelectContent>
                    {cargosVisiveis.map((c: any) => <SelectItem key={c.id} value={c.id}>{c.nome}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="col-span-6 md:col-span-4 space-y-2">
                <Label>Telefone</Label>
                <Input value={formatPhone(form.telefone)} onChange={(e) => setForm(anterior => atualizarTelefone(anterior, e.target.value))} />
              </div>
              <div className="col-span-6 md:col-span-4 space-y-2">
                <Label>WhatsApp</Label>
                <Input value={formatPhone(form.whatsapp)} onChange={(e) => setForm({ ...form, whatsapp: e.target.value })} />
              </div>
              <div className="col-span-12 md:col-span-4 space-y-2">
                <Label>E-mail</Label>
                <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              </div>
              {editId && contaLigada && isAdminOrManager && (
                <div className="col-span-12">
                  <AdicionarCelularAoAcesso tabela="funcionarios" cadastroId={editId} celular={form.telefone || form.whatsapp} />
                </div>
              )}
            </div>

            <div>
              <h3 className="text-sm font-semibold mb-2">Endereço</h3>
              <EnderecoFields value={endereco} onChange={(v) => setForm({ ...form, ...v })} />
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
