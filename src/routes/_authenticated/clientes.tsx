import { DocumentoInput } from "@/components/DocumentoInput";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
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
import { Plus, Pencil, Trash2, Search, KeyRound, MessageCircle } from "lucide-react";
import { toast } from "sonner";
import { EnderecoFields, emptyEndereco, type EnderecoData } from "@/components/EnderecoFields";
import { useServerFn } from "@tanstack/react-start";
import { AdicionarCelularAoAcesso } from "@/components/AdicionarCelularAoAcesso";
import { criarUsuarioAuth, resetarSenhaUsuario, excluirUsuarioCompleto, editarCadastroSistema } from "@/lib/usuarios.functions";
import { atualizarTelefone } from '@/lib/cadastro-contatos.shared';
import { useAuth } from "@/hooks/useAuth";
import { formatCPF, formatPhone, isValidCPF, onlyDigits, formatCurrency } from "@/lib/validators";
import { findDuplicates, type DuplicateItem } from "@/lib/duplicateCheck";
import { useDuplicateConfirm } from "@/components/DuplicateConfirm";
import { CurrencyInput } from "@/components/CurrencyInput";
import { Switch } from "@/components/ui/switch";
import { appMessage } from "@/components/AppMessage";
import { useDepositoAtual } from "@/hooks/useDepositoAtual";
import { useTelefoneCliente } from "@/hooks/useTelefoneCliente";
import { telefoneClienteMudou } from "@/lib/telefone-cliente";
import { MENSAGEM_BOAS_VINDAS_PADRAO, montarMensagemBoasVindas, linkWhatsAppBoasVindas } from "@/lib/boas-vindas";
import { MSG_SEM_PERMISSAO } from "@/lib/acesso.shared";

export const Route = createFileRoute("/_authenticated/clientes")({
  head: () => ({ meta: [
    { title: "Clientes — Entregas.net.br" },
    { name: "description", content: "Cadastro de clientes e autorização de compras fiado por estabelecimento." },
    { property: "og:title", content: "Clientes — Entregas.net.br" },
    { property: "og:description", content: "Gerencie cadastros e autorizações de conta corrente." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: ClientesPage,
});

interface Cliente {
  id: string;
  nome: string;
  cpf: string | null;
  telefone: string | null;
  whatsapp: string | null;
  cidade: string | null;
  limite_fiado: number;
  pode_comprar_fiado: boolean;
  ativo: boolean;
}

const empty = {
  nome: "", cpf: "", telefone: "", whatsapp: "",
  limite_fiado: "0", pode_comprar_fiado: false, observacoes: "", ponto_referencia: "", ativo: true, pode_pedir_app: true, ...emptyEndereco,
};


function ClientesPage() {
  const qc = useQueryClient();
  // Equipe (caixa) cadastra clientes; editar, excluir, criar o acesso e gravar a mensagem de
  // boas-vindas (empresa_config) são só do gerente, admin ou Master no servidor e no banco.
  const { isAdminOrManager, canRegister } = useAuth();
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
  const [telefoneOriginal, setTelefoneOriginal] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [inlineDups, setInlineDups] = useState<DuplicateItem[]>([]);
  const [enderecosExtras, setEnderecosExtras] = useState<any[]>([]);
  const { depositoId } = useDepositoAtual();
  const telefoneAlterado = telefoneClienteMudou(form.telefone, telefoneOriginal);
  const telefoneCliente = useTelefoneCliente(depositoId, form.telefone, editId, open && telefoneAlterado);
  const [msgBoasVindas, setMsgBoasVindas] = useState(MENSAGEM_BOAS_VINDAS_PADRAO);
  const [savingMsg, setSavingMsg] = useState(false);

  // Mensagem de boas-vindas editável por estabelecimento
  const { data: msgConfig } = useQuery({
    queryKey: ["empresa_config", depositoId, "boas_vindas"],
    enabled: !!depositoId,
    queryFn: async () => {
      const { data } = await supabase
        .from("empresa_config")
        .select("mensagem_boas_vindas")
        .eq("deposito_id", depositoId!)
        .maybeSingle();
      return ((data as any)?.mensagem_boas_vindas ?? MENSAGEM_BOAS_VINDAS_PADRAO) as string;
    },
  });

  useEffect(() => {
    if (msgConfig !== undefined) setMsgBoasVindas(msgConfig);
  }, [msgConfig]);

  async function salvarMensagem() {
    if (!depositoId) return;
    if (!isAdminOrManager) return appMessage.error(MSG_SEM_PERMISSAO);
    setSavingMsg(true);
    const { data: gravadas, error } = await supabase
      .from("empresa_config")
      .update({ mensagem_boas_vindas: msgBoasVindas.trim() || MENSAGEM_BOAS_VINDAS_PADRAO } as any)
      .eq("deposito_id", depositoId)
      .select("deposito_id");
    setSavingMsg(false);
    if (error) return appMessage.error("Não foi possível salvar a mensagem. Tente novamente.");
    // Sem linha devolvida, o RLS não deixou gravar (sem erro).
    if (!gravadas?.length) return appMessage.error(MSG_SEM_PERMISSAO);
    qc.invalidateQueries({ queryKey: ["empresa_config"] });
    appMessage.success("Mensagem de boas-vindas salva.");
  }

  function boasVindas(c: Cliente) {
    const texto = montarMensagemBoasVindas(msgBoasVindas, c.nome);
    const link = linkWhatsAppBoasVindas(c.whatsapp || c.telefone || "", texto);
    if (!link) return appMessage.error(`${c.nome} não tem WhatsApp cadastrado.`);
    window.open(link, "_blank");
  }

  // Verificação automática de duplicidade enquanto digita (debounce 500ms)
  useEffect(() => {
    if (!open) { setInlineDups([]); return; }
    const cpf = onlyDigits(form.cpf);
    const tel = onlyDigits(form.telefone);
    const wa = onlyDigits(form.whatsapp);
    if (!cpf && tel.length < 10 && wa.length < 10) {
      setInlineDups([]);
      return;
    }
    const handle = setTimeout(async () => {
      try {
        const dups = await findDuplicates({
          cpfCnpj: cpf.length === 11 ? cpf : undefined,
          telefone: tel.length >= 10 ? tel : undefined,
          whatsapp: wa.length >= 10 ? wa : undefined,
          excludeClienteId: editId ?? undefined,
        });
        setInlineDups(dups);
      } catch { /* silencioso */ }
    }, 500);
    return () => clearTimeout(handle);
  }, [open, form.cpf, form.telefone, form.whatsapp, editId]);

  const { data: clientes = [], isLoading } = useQuery({
    queryKey: ["clientes"],
    queryFn: async () => {
      const { data, error } = await supabase.from("clientes").select("*").order("nome");
      if (error) throw error;
      return data as Cliente[];
    },
  });

  const filtered = clientes.filter((c) =>
    [c.nome, c.cpf ?? "", c.telefone ?? ""].some((v) => v.toLowerCase().includes(search.toLowerCase())),
  );

  function startNew() {
    setTelefoneOriginal(null);
    setEditId(null);
    setContaLigada(false);
    setForm({ ...empty });
    setEnderecosExtras([]);
    setOpen(true);
  }

  async function startEdit(c: Cliente) {
    const { data } = await supabase.from("clientes").select("*").eq("id", c.id).single();
    if (!data) return;
    setEditId(c.id);
    setContaLigada(!!data.portal_usuario_id);
    setTelefoneOriginal(data.telefone ?? "");
    setForm({
      nome: data.nome,
      cpf: data.cpf ? formatCPF(data.cpf) : "",
      telefone: data.telefone ?? "",
      whatsapp: data.whatsapp ?? "",
      
      limite_fiado: String(data.limite_fiado ?? 0),
      pode_comprar_fiado: data.pode_comprar_fiado,
      observacoes: data.observacoes ?? "",
      ponto_referencia: (data as any).ponto_referencia ?? "",
      ativo: data.ativo,
      pode_pedir_app: (data as any).pode_pedir_app ?? true,

      cep: data.cep ?? "",
      logradouro: data.logradouro ?? "",
      numero: data.numero ?? "",
      complemento: data.complemento ?? "",
      bairro: data.bairro ?? "",
      cidade: data.cidade ?? "",
      uf: data.uf ?? "",
    });
    const { data: extras } = await supabase
      .from("cliente_enderecos")
      .select("*")
      .eq("cliente_id", c.id)
      .order("created_at", { ascending: true });
    setEnderecosExtras(extras ?? []);
    setOpen(true);
  }

  async function save() {
    if (telefoneCliente.bloqueado) return toast.error(telefoneCliente.mensagem);
    if (!form.nome.trim()) return toast.error("Nome é obrigatório");
    if (form.cpf && !isValidCPF(form.cpf)) return toast.error("CPF inválido");
    if (telefoneAlterado && depositoId && onlyDigits(form.telefone).length >= 10) {
      const { data: existe, error } = await supabase.rpc("cliente_telefone_cadastrado", { _deposito: depositoId, _telefone: onlyDigits(form.telefone), _ignorar: editId ?? undefined });
      if (error) return toast.error("Não foi possível verificar o telefone. Tente novamente.");
      if (existe) return toast.error("Este telefone já está cadastrado neste estabelecimento. Utilize o cadastro existente.");
    }

    const dups = await findDuplicates({
      cpfCnpj: form.cpf,
      telefone: form.telefone,
      whatsapp: form.whatsapp,
      excludeClienteId: editId ?? undefined,
    });
    if (!(await dupConfirm.confirm(dups))) return;


    const payload: any = {
      nome: form.nome,
      cpf: form.cpf ? onlyDigits(form.cpf) : null,
      telefone: onlyDigits(form.telefone) || null,
      whatsapp: onlyDigits(form.whatsapp) || null,
      
      limite_fiado: Number(form.limite_fiado) || 0,
      pode_comprar_fiado: form.pode_comprar_fiado,
      observacoes: form.observacoes || null,
      ponto_referencia: form.ponto_referencia || null,
      ativo: form.ativo,
      pode_pedir_app: form.pode_pedir_app,

      cep: onlyDigits(form.cep) || null,
      logradouro: form.logradouro || null,
      numero: form.numero || null,
      complemento: form.complemento || null,
      bairro: form.bairro || null,
      cidade: form.cidade || null,
      uf: form.uf || null,
    };

    try {
      if (editId) await editarCadastro({ data: { id: editId, tabela: 'clientes', dados: payload } });
      else {
        const { error } = await supabase.from('clientes').insert(payload);
        if (error) throw error;
      }
    } catch (error: any) { return toast.error(error.message); }

    // Novas contas recebem uma senha provisória individual; contas existentes mantêm a senha.
    const acessoCelular = payload.telefone || payload.whatsapp;
    if (!editId && !isAdminOrManager) {
      // A conta de acesso é criada só por gerente (servidor); o cliente também pode se cadastrar no app.
      toast.success("Cliente cadastrado. A conta de acesso ao app é criada pelo gerente.");
    } else if (!editId && (payload.cpf || acessoCelular)) {
      try {
        const acesso = await criarAuth({ data: { cpf: payload.cpf || undefined, telefone: acessoCelular || undefined, nome: payload.nome, role: "cliente" } });
        appMessage.success(acesso.senhaProvisoria
          ? `Cadastro realizado. Senha provisória: ${acesso.senhaProvisoria} — informe ao usuário; a troca é obrigatória no primeiro acesso.`
          : "Cadastro realizado. O usuário já possui conta: mantenha a senha atual.");
      } catch (e: any) {
        toast.warning(`Cliente cadastrado, mas conta de acesso falhou: ${e.message}`);
      }
    } else {
      toast.success(editId ? "Cliente atualizado" : "Cliente cadastrado");
    }
    setOpen(false);
    qc.invalidateQueries({ queryKey: ["clientes"] });
  }

  async function reset(c: Cliente) {
    const celular = onlyDigits(c.telefone ?? "") || onlyDigits(c.whatsapp ?? "");
    if (!c.cpf && celular.length < 10) return toast.error("Cliente sem CPF e sem celular, não há conta para resetar.");
    if (!confirm(`Resetar senha de ${c.nome} com uma senha provisória individual?`)) return;
    try {
      const resultado = await resetSenha({ data: { cpf: c.cpf || undefined, telefone: celular || undefined } });
      appMessage.success(`Senha provisória: ${resultado.senhaProvisoria} — informe ao usuário; a troca é obrigatória no primeiro acesso.`);
    } catch (e: any) {
      toast.error(e.message);
    }
  }

  async function remove(c: Cliente) {
    if (!confirm(`Excluir ${c.nome}? Se ele tiver histórico de fiado ou de compras, será desativado em vez de apagado, e o histórico fica.`)) return;
    try {
      const resultado = await excluirCompleto({ data: { clienteId: c.id, cpf: c.cpf || undefined, telefone: onlyDigits(c.telefone ?? "") || onlyDigits(c.whatsapp ?? "") || undefined } });
      // D3: com histórico, o servidor desativa o cliente e diz por quê.
      if (resultado.desativado && resultado.mensagem) appMessage.success(resultado.mensagem);
      else toast.success("Cadastro removido completamente");
      qc.invalidateQueries({ queryKey: ["clientes"] });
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
        title="Clientes"
        description="Cadastro de clientes (CPF opcional) com busca automática por CEP."
        actions={canRegister && <Button onClick={startNew}><Plus className="h-4 w-4 mr-1" /> Novo cliente</Button>}
      />

      <Card className="mb-3">
        <CardContent className="p-4 space-y-2">
          <Label htmlFor="msg-boas-vindas">Mensagem de boas-vindas (WhatsApp)</Label>
          <Textarea
            id="msg-boas-vindas"
            rows={7}
            value={msgBoasVindas}
            onChange={(e) => setMsgBoasVindas(e.target.value)}
          />
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <p className="text-xs text-muted-foreground">
              Use {"{cliente}"} no texto para incluir o nome do cliente. Ela é enviada pelo botão "Boas Vindas" de cada cadastro.
            </p>
            {isAdminOrManager && (
              <Button size="sm" variant="outline" onClick={salvarMensagem} disabled={savingMsg}>
                {savingMsg ? "Salvando..." : "Salvar mensagem"}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>


      <div className="relative mb-3 max-w-sm">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input className="pl-9" placeholder="Buscar..." value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      <Card>
        <CardContent className="p-0 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nome</TableHead>
                <TableHead className="hidden md:table-cell">CPF</TableHead>
                <TableHead>Telefone</TableHead>
                <TableHead className="hidden md:table-cell">Cidade</TableHead>
                <TableHead className="hidden text-right md:table-cell">Limite fiado</TableHead>
                <TableHead className="text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">Carregando...</TableCell></TableRow>}
              {!isLoading && filtered.length === 0 && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">Nenhum cliente.</TableCell></TableRow>}
              {filtered.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-medium">
                    {c.nome}
                    {!c.ativo && <span className="ml-2 text-xs font-normal text-muted-foreground">(inativo)</span>}
                  </TableCell>
                  <TableCell className="hidden font-mono text-xs md:table-cell">{c.cpf ? formatCPF(c.cpf) : "-"}</TableCell>
                  <TableCell className="whitespace-nowrap">{c.telefone ? formatPhone(c.telefone) : "-"}</TableCell>
                  <TableCell className="hidden md:table-cell">{c.cidade ?? "-"}</TableCell>
                  <TableCell className="hidden text-right md:table-cell">{c.pode_comprar_fiado ? formatCurrency(Number(c.limite_fiado)) : "Não autorizado"}</TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button size="sm" variant="outline" className="h-10 sm:h-8" title="Enviar mensagem de boas-vindas pelo WhatsApp" aria-label="Boas Vindas" onClick={() => boasVindas(c)}>
                        <MessageCircle className="h-4 w-4 sm:mr-1" /><span className="hidden sm:inline"> Boas Vindas</span>
                      </Button>
                      {isAdminOrManager && (
                        <>
                          <Button size="icon" variant="ghost" onClick={() => startEdit(c)}><Pencil className="h-4 w-4" /></Button>
                          <Button size="icon" variant="ghost" title="Redefinir senha provisória" onClick={() => reset(c)}>
                            <KeyRound className="h-4 w-4 text-warning" />
                          </Button>
                          <Button size="icon" variant="ghost" onClick={() => remove(c)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
                        </>
                      )}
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
            <DialogTitle>{editId ? "Editar cliente" : "Novo cliente"}</DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            <div className="grid grid-cols-12 gap-3">
              <div className="col-span-12 md:col-span-6 space-y-2">
                <Label>Nome *</Label>
                <Input value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} />
              </div>
              <div className="col-span-6 md:col-span-3 space-y-2">
                <Label>CPF (opcional)</Label>
                <DocumentoInput kind="cpf" value={form.cpf} onChange={(e) => setForm({ ...form, cpf: formatCPF(e.target.value) })} placeholder="000.000.000-00" />
              </div>
              <div className="col-span-6 md:col-span-4 space-y-2">
                <Label>Telefone</Label>
                <Input aria-label="Telefone do cliente" value={formatPhone(form.telefone)} onChange={(e) => setForm(anterior => atualizarTelefone(anterior, e.target.value))} />
              </div>
              <div className="col-span-6 md:col-span-4 space-y-2">
                <Label>WhatsApp</Label>
                <Input value={formatPhone(form.whatsapp)} onChange={(e) => setForm({ ...form, whatsapp: e.target.value })} />
              </div>
              {editId && contaLigada && isAdminOrManager && (
                <div className="col-span-12">
                  <AdicionarCelularAoAcesso tabela="clientes" cadastroId={editId} celular={form.telefone || form.whatsapp} />
                </div>
              )}

            </div>

            {telefoneCliente.mensagem && <p role="alert" className="text-sm text-destructive">{telefoneCliente.mensagem}</p>}
            {inlineDups.length > 0 && (
              <div className="rounded-md border border-warning bg-warning/10 p-3 text-sm">
                <p className="font-semibold text-warning-foreground">
                  ⚠ Já existe(m) cadastro(s) com os dados informados:
                </p>
                <ul className="list-disc pl-5 mt-1 text-xs">
                  {inlineDups.map((i, k) => (
                    <li key={k}>
                      <strong>{i.campo}:</strong> {i.valor} — {i.tabela}
                      {i.nome ? ` (${i.nome})` : ""}
                    </li>
                  ))}
                </ul>
              </div>
            )}


            <div>
              <h3 className="text-sm font-semibold mb-2">Endereço principal</h3>
              <EnderecoFields value={endereco} onChange={(v) => setForm({ ...form, ...v })} />
            </div>

            {editId && enderecosExtras.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold mb-2">
                  Outros endereços cadastrados ({enderecosExtras.length})
                </h3>
                <div className="space-y-2">
                  {enderecosExtras.map((e) => {
                    const linha = [e.logradouro, e.numero, e.complemento, e.bairro, e.cidade, e.uf]
                      .filter(Boolean).join(", ");
                    return (
                      <div key={e.id} className="rounded-md border p-2 text-sm">
                        {e.rotulo && <p className="font-medium">{e.rotulo}</p>}
                        <p>{linha}</p>
                        {e.cep && <p className="text-xs text-muted-foreground">CEP: {e.cep}</p>}
                        {e.ponto_referencia && (
                          <p className="text-xs text-muted-foreground">Ref.: {e.ponto_referencia}</p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="space-y-2">
              <Label>Ponto de Referência</Label>
              <Textarea
                rows={2}
                value={form.ponto_referencia}
                onChange={(e) => setForm({ ...form, ponto_referencia: e.target.value })}
                placeholder="Ex: próximo à padaria, portão azul, em frente à praça..."
              />
            </div>

            <div className="space-y-2">
              <Label>Observações</Label>
              <Textarea value={form.observacoes} onChange={(e) => setForm({ ...form, observacoes: e.target.value })} />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Switch id="autorizar-fiado" checked={form.pode_comprar_fiado} onCheckedChange={checked => setForm({ ...form, pode_comprar_fiado: checked })} />
              <Label htmlFor="autorizar-fiado">Autorizar compras fiado (conta corrente)</Label>
              {form.pode_comprar_fiado && (
                <div className="flex w-full items-center gap-2 sm:ml-auto sm:w-auto">
                  <Label htmlFor="limite-fiado" className="whitespace-nowrap">Limite fiado</Label>
                  <CurrencyInput
                    id="limite-fiado"
                    className="flex-1 sm:w-40 sm:flex-none"
                    value={form.limite_fiado}
                    onChange={(n) => setForm({ ...form, limite_fiado: String(n) })}
                  />
                </div>
              )}
            </div>

            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4"
                checked={form.pode_pedir_app}
                onChange={(e) => setForm({ ...form, pode_pedir_app: e.target.checked })}
              />
              Fazer pedido pelo App
            </label>

          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
            <Button onClick={save} disabled={telefoneCliente.bloqueado}>Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {dupConfirm.Dialog}
    </div>
  );
}
