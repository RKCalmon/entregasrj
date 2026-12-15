import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { appMessage } from "@/components/AppMessage";
import { useEffect, useState } from "react";
import { useQueryClient, useQuery, useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { MSG_SEM_PERMISSAO } from "@/lib/acesso.shared";
import { useEmpresa } from "@/hooks/useEmpresa";
import { useDepositoAtual } from "@/hooks/useDepositoAtual";
import { 
  listarDepositos, 
  criarDeposito, 
  alterarStatusDeposito,
  editarDeposito,
  excluirDeposito
} from "@/lib/depositos.functions";
import { onlyDigits as digits, formatCPF, isValidCPF } from "@/lib/validators";
import { Switch } from "@/components/ui/switch";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { ErroEmLinha, useErroEmLinha } from "@/components/ErroEmLinha";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EnderecoFields, type EnderecoData, emptyEndereco } from "@/components/EnderecoFields";
import { formatCNPJ, formatPhone, isValidCNPJ, onlyDigits } from "@/lib/validators";
import { toast } from "sonner";
import { caminhoDaImagemDaLoja } from "@/lib/imagens-loja";
import { Textarea } from "@/components/ui/textarea";
import { Upload, ShieldAlert, Megaphone, CalendarIcon, Lock, Pencil, Trash2 } from "lucide-react";
import { DivulgacaoDialog } from "@/components/DivulgacaoDialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { NfceTab } from "@/components/NfceTab";
import { CardapioConfig } from "@/components/CardapioConfig";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export const Route = createFileRoute("/_authenticated/configuracoes")({
  head: () => ({ meta: [
    { title: "Configurações — Entregas.net.br" },
    { name: "description", content: "Dados e configurações do estabelecimento no Entregas.net.br." },
    { property: "og:title", content: "Configurações — Entregas.net.br" },
    { property: "og:description", content: "Gerencie dados e configurações do seu estabelecimento." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: ConfiguracoesPage,
});

function ConfiguracoesPage() {
  const { loading, isMaster: isSuperAdmin, isAdminOrManager } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: empresa } = useEmpresa();
  const { depositoId } = useDepositoAtual();

  const [razaoSocial, setRazaoSocial] = useState("");
  const [nomeFantasia, setNomeFantasia] = useState("");
  const [cnpj, setCnpj] = useState("");
  const [telefone, setTelefone] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [email, setEmail] = useState("");
  const [endereco, setEndereco] = useState<EnderecoData>(emptyEndereco);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [mensagemFaleConosco, setMensagemFaleConosco] = useState("");
  const [slogan, setSlogan] = useState("");
  const [dataLimite, setDataLimite] = useState<Date | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [savingBloqueio, setSavingBloqueio] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [divulgacaoOpen, setDivulgacaoOpen] = useState(false);

  // Configurações da loja: admin, gerente ou Master (empresa_config só o gerente grava, 0051).
  const podeConfigurar = isAdminOrManager;

  useEffect(() => {
    if (!empresa) return;
    setRazaoSocial(empresa.razao_social ?? "");
    setNomeFantasia(empresa.nome_fantasia ?? "");
    setCnpj(empresa.cnpj ? formatCNPJ(empresa.cnpj) : "");
    setTelefone(empresa.telefone ? formatPhone(empresa.telefone) : "");
    setWhatsapp(empresa.whatsapp ? formatPhone(empresa.whatsapp) : "");
    setEmail(empresa.email ?? "");
    setEndereco({
      cep: empresa.cep ?? "",
      logradouro: empresa.logradouro ?? "",
      numero: empresa.numero ?? "",
      complemento: empresa.complemento ?? "",
      bairro: empresa.bairro ?? "",
      cidade: empresa.cidade ?? "",
      uf: empresa.uf ?? "",
    });
    setLogoUrl(empresa.logo_url ?? null);
    setMensagemFaleConosco((empresa as any).mensagem_fale_conosco ?? "");
    setSlogan((empresa as any).slogan ?? "");
    const dl = (empresa as any).data_limite_acesso as string | null | undefined;
    setDataLimite(dl ? new Date(dl + "T00:00:00") : undefined);
  }, [empresa]);

  if (loading) return null;
  if (!podeConfigurar) {
    return (
      <div className="max-w-xl mx-auto mt-16">
        <Card>
          <CardContent className="py-12 text-center space-y-3">
            <ShieldAlert className="h-10 w-10 mx-auto text-destructive" />
            <h2 className="text-lg font-semibold">Acesso restrito</h2>
            <p className="text-sm text-muted-foreground">
              Esta área é exclusiva do gerente e do diretor da loja.
            </p>
            <Button variant="outline" onClick={() => navigate({ to: "/" })}>Voltar ao painel</Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  async function handleLogoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    let path: string;
    try { path = caminhoDaImagemDaLoja(depositoId, "logo", file.name); }
    catch (err) { return toast.error((err as Error).message); }
    setUploading(true);
    const { error } = await supabase.storage.from("empresa").upload(path, file, { upsert: true });
    if (error) { setUploading(false); return toast.error("Falha no upload: " + error.message); }
    const { data } = await supabase.storage.from("empresa").createSignedUrl(path, 60 * 60 * 24 * 365 * 5);
    const url = data?.signedUrl ?? null;
    setLogoUrl(url);
    setUploading(false);
    toast.success("Logo enviada");
  }

  async function handleSave() {
    if (cnpj && !isValidCNPJ(cnpj)) return toast.error("CNPJ inválido");
    setSaving(true);
    const { data: gravadas, error } = await supabase
      .from("empresa_config")
      .update({
        razao_social: razaoSocial || null,
        nome_fantasia: nomeFantasia || null,
        cnpj: cnpj ? onlyDigits(cnpj) : null,
        telefone: telefone ? onlyDigits(telefone) : null,
        whatsapp: whatsapp ? onlyDigits(whatsapp) : null,
        email: email || null,
        cep: endereco.cep ? onlyDigits(endereco.cep) : null,
        logradouro: endereco.logradouro || null,
        numero: endereco.numero || null,
        complemento: endereco.complemento || null,
        bairro: endereco.bairro || null,
        cidade: endereco.cidade || null,
        uf: endereco.uf || null,
        logo_url: logoUrl,
        mensagem_fale_conosco: mensagemFaleConosco.trim() || null,
        slogan: slogan.trim() || null,
      } as any)
      .eq("deposito_id", depositoId!)
      .select("deposito_id");
    setSaving(false);
    if (error) return toast.error("Erro ao salvar: " + error.message);
    // Sem linha devolvida, o RLS não deixou gravar (sem erro).
    if (!gravadas?.length) return toast.error(MSG_SEM_PERMISSAO);
    qc.invalidateQueries({ queryKey: ["empresa_config"] });
    toast.success("Configurações salvas");
  }

  async function handleSaveBloqueio() {
    setSavingBloqueio(true);
    const value = dataLimite ? format(dataLimite, "yyyy-MM-dd") : null;
    const { data: bloqueioGravado, error } = await supabase
      .from("empresa_config")
      .update({ data_limite_acesso: value } as any)
      .eq("deposito_id", depositoId!)
      .select("deposito_id");
    setSavingBloqueio(false);
    if (error) return toast.error(error.code === "42501" ? MSG_SEM_PERMISSAO : "Erro ao salvar: " + error.message);
    if (!bloqueioGravado?.length) return toast.error(MSG_SEM_PERMISSAO);
    qc.invalidateQueries({ queryKey: ["empresa_config"] });
    qc.invalidateQueries({ queryKey: ["empresa_config_publica"] });
    toast.success(value ? "Data de bloqueio atualizada" : "Bloqueio removido");
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Configurações da Empresa" description="Estes dados aparecem em recibos, relatórios e na tela de login." />

      <Tabs defaultValue="empresa">
        <TabsList>
          <TabsTrigger value="empresa">Empresa</TabsTrigger>
          <TabsTrigger value="mensagens">Mensagens</TabsTrigger>
          <TabsTrigger value="cardapio">Cardápio</TabsTrigger>
          {isSuperAdmin && <TabsTrigger value="bloqueio">Bloqueio do sistema</TabsTrigger>}
          {isSuperAdmin && <TabsTrigger value="nfce">NFC-e</TabsTrigger>}
          {isSuperAdmin && <TabsTrigger value="depositos">Clientes</TabsTrigger>}
        </TabsList>

        {isSuperAdmin && (
          <TabsContent value="nfce" className="space-y-6 pt-4">
            <NfceTab depositoId={depositoId} empresa={empresa} />
          </TabsContent>
        )}
        {isSuperAdmin && (
          <TabsContent value="depositos" className="space-y-6 pt-4">
            <DepositosTab />
          </TabsContent>
        )}

        <TabsContent value="cardapio" className="space-y-6 pt-4">
          <CardapioConfig depositoId={depositoId ?? null} />
          {depositoId && <PedidoCozinhaConfig depositoId={depositoId} />}
        </TabsContent>

        <TabsContent value="empresa" className="space-y-6 pt-4">
          <Card>
            <CardHeader><CardTitle>Logomarca</CardTitle></CardHeader>
            <CardContent className="flex items-center gap-4 flex-wrap">
              <div className="h-24 w-24 rounded-lg border bg-muted flex items-center justify-center overflow-hidden">
                {logoUrl ? <img src={logoUrl} alt="Logo" className="h-full w-full object-contain" /> : <span className="text-xs text-muted-foreground">Sem logo</span>}
              </div>
              <div>
                <Label htmlFor="logo-upload" className="cursor-pointer inline-flex items-center gap-2 px-3 py-2 rounded-md border bg-background hover:bg-accent text-sm">
                  <Upload className="h-4 w-4" /> {uploading ? "Enviando..." : "Enviar logomarca"}
                </Label>
                <Input id="logo-upload" type="file" accept="image/*" className="hidden" onChange={handleLogoUpload} disabled={uploading} />
                <p className="text-xs text-muted-foreground mt-2">PNG, JPG ou SVG.</p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Dados da empresa</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-2"><Label>Razão Social</Label><Input value={razaoSocial} onChange={(e) => setRazaoSocial(e.target.value)} /></div>
                <div className="space-y-2"><Label>Nome Fantasia</Label><Input value={nomeFantasia} onChange={(e) => setNomeFantasia(e.target.value)} /></div>
                <div className="space-y-2"><Label>CNPJ</Label><Input value={cnpj} onChange={(e) => setCnpj(formatCNPJ(e.target.value))} placeholder="00.000.000/0000-00" /></div>
                <div className="space-y-2"><Label>E-mail</Label><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
                <div className="space-y-2"><Label>Telefone</Label><Input value={telefone} onChange={(e) => setTelefone(formatPhone(e.target.value))} placeholder="(00) 0000-0000" /></div>
                <div className="space-y-2"><Label>WhatsApp</Label><Input value={whatsapp} onChange={(e) => setWhatsapp(formatPhone(e.target.value))} placeholder="(00) 00000-0000" /></div>
              </div>
              <div className="space-y-2">
                <Label>Slogan (subtítulo da tela de login)</Label>
                <Input value={slogan} onChange={(e) => setSlogan(e.target.value)} placeholder="Estabelecimento de Bebidas & Lanchonete" />
                <p className="text-xs text-muted-foreground">Aparece abaixo do nome na tela inicial de acesso.</p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Endereço</CardTitle></CardHeader>
            <CardContent><EnderecoFields value={endereco} onChange={setEndereco} /></CardContent>
          </Card>

          <div className="flex justify-end">
            <Button onClick={handleSave} disabled={saving}>{saving ? "Salvando..." : "Salvar configurações"}</Button>
          </div>
        </TabsContent>

        <TabsContent value="mensagens" className="space-y-6 pt-4">
          <Card>
            <CardHeader><CardTitle>Mensagem "Fale conosco"</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              <Label>Mensagem enviada quando o cliente clica em "Fale conosco" no portal</Label>
              <Textarea rows={3} value={mensagemFaleConosco} onChange={(e) => setMensagemFaleConosco(e.target.value)} placeholder="Olá {nome}, estou precisando de ajuda, favor me retornar assim que possível" />
              <p className="text-xs text-muted-foreground">
                Use <code className="px-1 rounded bg-muted">{"{nome}"}</code> para inserir automaticamente o nome fantasia do estabelecimento.
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Mensagem de Divulgação</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm text-muted-foreground">
                Componha uma mensagem com imagem e envie para o WhatsApp dos clientes selecionados.
              </p>
              <Button variant="outline" onClick={() => setDivulgacaoOpen(true)}>
                <Megaphone className="h-4 w-4 mr-2" /> Abrir mensagem de divulgação
              </Button>
            </CardContent>
          </Card>

          <div className="flex justify-end">
            <Button onClick={handleSave} disabled={saving}>{saving ? "Salvando..." : "Salvar configurações"}</Button>
          </div>
        </TabsContent>

        {/* Só o Master altera data_limite_acesso (gatilho de 0051). */}
        {isSuperAdmin && (
        <TabsContent value="bloqueio" className="space-y-6 pt-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Lock className="h-5 w-5" /> Bloqueio do sistema</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-muted-foreground">
                Defina uma data limite para que os demais usuários possam acessar o sistema.
                A partir do dia seguinte à data informada, todos (exceto o Master) verão o aviso de "SISTEMA BLOQUEADO".
                Deixe em branco para liberar o acesso por tempo indeterminado.
              </p>

              <div className="space-y-2">
                <Label>Data limite de acesso</Label>
                <div className="flex flex-wrap items-center gap-2">
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button variant="outline" className={cn("w-[260px] justify-start text-left font-normal", !dataLimite && "text-muted-foreground")}>
                        <CalendarIcon className="mr-2 h-4 w-4" />
                        {dataLimite ? format(dataLimite, "PPP", { locale: ptBR }) : <span>Selecione uma data</span>}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar mode="single" selected={dataLimite} onSelect={setDataLimite} initialFocus locale={ptBR} className={cn("p-3 pointer-events-auto")} />
                    </PopoverContent>
                  </Popover>
                  {dataLimite && (
                    <Button variant="ghost" onClick={() => setDataLimite(undefined)}>Limpar</Button>
                  )}
                </div>
              </div>

              <div className="flex justify-end">
                <Button onClick={handleSaveBloqueio} disabled={savingBloqueio}>
                  {savingBloqueio ? "Salvando..." : "Salvar bloqueio"}
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
        )}
      </Tabs>

      <DivulgacaoDialog open={divulgacaoOpen} onOpenChange={setDivulgacaoOpen} />
    </div>
  );
}

function DepositosTab() {
  const listar = useServerFn(listarDepositos);
  const criar = useServerFn(criarDeposito);
  const alterarStatus = useServerFn(alterarStatusDeposito);
  const editar = useServerFn(editarDeposito);
  const excluir = useServerFn(excluirDeposito);
  const qc = useQueryClient();

  const [nome, setNome] = useState("");
  const [slug, setSlug] = useState("");
  const [dirNome, setDirNome] = useState("");
  const [dirCpf, setDirCpf] = useState("");

  const [editingDep, setEditingDep] = useState<any>(null);
  const [editNome, setEditNome] = useState("");
  const [editSlug, setEditSlug] = useState("");

  const [deletingId, setDeletingId] = useState<string | null>(null);

  const { data: depositos = [], isLoading } = useQuery({
    queryKey: ["admin_depositos"],
    queryFn: () => listar(),
  });

  const criarMut = useMutation({
    mutationFn: async () => {
      if (nome.trim().length < 2) throw new Error("Informe o nome do estabelecimento.");
      const s = (slug || nome)
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      const cpf = digits(dirCpf);
      if (dirNome || cpf) {
        if (dirNome.trim().length < 2) throw new Error("Informe o nome do Diretor.");
        if (!isValidCPF(cpf)) throw new Error("CPF do Diretor inválido.");
      }
      return criar({
        data: {
          nome: nome.trim(),
          slug: s,
          diretor: dirNome && cpf ? { nome: dirNome.trim(), cpf } : undefined,
        },
      });
    },
    onSuccess: (resultado) => {
      appMessage.success(resultado.senhaProvisoria
        ? `Estabelecimento criado. Senha provisória do Diretor: ${resultado.senhaProvisoria} — informe ao Diretor; a troca é obrigatória no primeiro acesso.`
        : "Estabelecimento criado.");
      setNome(""); setSlug(""); setDirNome(""); setDirCpf("");
      qc.invalidateQueries({ queryKey: ["admin_depositos"] });
      qc.invalidateQueries({ queryKey: ["meus_depositos"] });
    },
    onError: (e: any) => toast.error(e?.message ?? "Erro ao criar estabelecimento"),
  });

  const editarMut = useMutation({
    mutationFn: async () => {
      if (editNome.trim().length < 2) throw new Error("Informe o nome do estabelecimento.");
      if (editSlug.trim().length < 2) throw new Error("Informe o slug.");
      return editar({
        data: {
          id: editingDep.id,
          nome: editNome.trim(),
          slug: editSlug.trim(),
        },
      });
    },
    onSuccess: () => {
      toast.success("Estabelecimento atualizado.");
      setEditingDep(null);
      qc.invalidateQueries({ queryKey: ["admin_depositos"] });
      qc.invalidateQueries({ queryKey: ["meus_depositos"] });
    },
    onError: (e: any) => toast.error(e?.message ?? "Erro ao editar estabelecimento"),
  });

  const excluirMut = useMutation({
    mutationFn: (id: string) => excluir({ data: { id } }),
    onSuccess: () => {
      toast.success("Estabelecimento e todos os dados vinculados foram excluídos.");
      setDeletingId(null);
      qc.invalidateQueries();
    },
    onError: (e: any) => toast.error(e?.message ?? "Erro ao excluir"),
  });

  const statusMut = useMutation({
    mutationFn: (v: { id: string; ativo: boolean }) => alterarStatus({ data: v }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin_depositos"] });
      qc.invalidateQueries({ queryKey: ["meus_depositos"] });
    },
    onError: (e: any) => toast.error(e?.message ?? "Erro ao atualizar"),
  });

  function startEdit(d: any) {
    setEditingDep(d);
    setEditNome(d.nome);
    setEditSlug(d.slug);
  }

  return (
    <>
      <Card>
        <CardHeader><CardTitle>Novo estabelecimento</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="space-y-2"><Label>Nome do estabelecimento</Label><Input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Estabelecimento 20" /></div>
            <div className="space-y-2"><Label>Slug (URL pública)</Label><Input value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="deposito-20" /></div>
          </div>
          <div className="pt-2 border-t space-y-3">
            <p className="text-sm text-muted-foreground">
              Diretor inicial (opcional). Será gerada uma senha provisória individual e a troca será exigida no primeiro acesso.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="space-y-2"><Label>Nome do Diretor</Label><Input value={dirNome} onChange={(e) => setDirNome(e.target.value)} /></div>
              <div className="space-y-2"><Label>CPF do Diretor</Label><Input value={dirCpf} onChange={(e) => setDirCpf(formatCPF(e.target.value))} placeholder="000.000.000-00" /></div>
            </div>
          </div>
          <div className="flex justify-end">
            <Button onClick={() => criarMut.mutate()} disabled={criarMut.isPending}>
              {criarMut.isPending ? "Criando..." : "Criar estabelecimento"}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Estabelecimentos cadastrados</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {isLoading ? (
            <p className="text-sm text-muted-foreground">Carregando...</p>
          ) : depositos.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhum estabelecimento cadastrado.</p>
          ) : (
            depositos.map((d: any) => {
              const configuredName = d.nome;
              return (
                <div key={d.id} className="flex flex-col items-start justify-between gap-3 rounded-md border p-3 sm:flex-row sm:items-center">
                  <div className="min-w-0">
                    <p className="font-medium break-words">{configuredName}</p>
                    <p className="text-xs text-muted-foreground break-all">www.entregas.net.br/pedidos/{d.slug.replace(/^deposito-/, "")}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="flex items-center gap-2 mr-2">
                      <span className="text-xs text-muted-foreground">{d.ativo ? "Ativo" : "Inativo"}</span>
                      <Switch
                        checked={d.ativo}
                        onCheckedChange={(v) => statusMut.mutate({ id: d.id, ativo: v })}
                      />
                    </div>
                    <Button variant="ghost" size="icon" className="h-10 w-10 sm:h-8 sm:w-8" aria-label={`Editar ${configuredName}`} title="Editar estabelecimento" onClick={() => startEdit(d)}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button variant="ghost" size="icon" className="h-10 w-10 text-destructive hover:text-destructive sm:h-8 sm:w-8" aria-label={`Excluir ${configuredName}`} title="Excluir estabelecimento" onClick={() => setDeletingId(d.id)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      <Dialog open={!!editingDep} onOpenChange={(o) => !o && setEditingDep(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Editar Estabelecimento</DialogTitle></DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>Nome do estabelecimento (Sistema)</Label>
              <Input value={editNome} onChange={(e) => setEditNome(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Slug (URL pública)</Label>
              <Input value={editSlug} onChange={(e) => setEditSlug(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditingDep(null)}>Cancelar</Button>
            <Button onClick={() => editarMut.mutate()} disabled={editarMut.isPending}>
              {editarMut.isPending ? "Salvando..." : "Salvar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deletingId} onOpenChange={(o) => !o && setDeletingId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir estabelecimento?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta ação não pode ser desfeita. Todos os clientes, produtos, equipe, vendas e demais dados deste estabelecimento serão excluídos permanentemente.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction 
              onClick={() => deletingId && excluirMut.mutate(deletingId)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {excluirMut.isPending ? "Excluindo..." : "Excluir"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/**
 * Bloco 3: "Pizza meio a meio cobra" (empresa_config.regra_sabores) e "Imprimir comanda da cozinha"
 * (empresa_config.comanda_cozinha). Só o gerente grava (RLS de empresa_config, 0051); sem linha
 * devolvida, a gravação foi recusada.
 */
function PedidoCozinhaConfig({ depositoId }: { depositoId: string }) {
  const qc = useQueryClient();
  const { erro, setErro, falhou } = useErroEmLinha();
  const [salvando, setSalvando] = useState(false);
  const [regra, setRegra] = useState<"maior" | "media">("maior");
  const [comanda, setComanda] = useState(false);
  const consulta = useQuery({
    queryKey: ["empresa_config_pedido", depositoId],
    queryFn: async () => {
      // TODO(tipos do Lovable): as colunas da 0066 entram nos tipos gerados na regeneração.
      const { data, error } = await (supabase as any).from("empresa_config")
        .select("regra_sabores, comanda_cozinha").eq("deposito_id", depositoId).maybeSingle();
      if (error) throw new Error(error.message);
      return (data ?? null) as { regra_sabores: string | null; comanda_cozinha: boolean | null } | null;
    },
  });
  useEffect(() => {
    if (!consulta.data) return;
    setRegra(consulta.data.regra_sabores === "media" ? "media" : "maior");
    setComanda(!!consulta.data.comanda_cozinha);
  }, [consulta.data]);

  async function salvar() {
    setSalvando(true); setErro(null);
    try {
      const { data, error } = await (supabase as any).from("empresa_config")
        .update({ regra_sabores: regra, comanda_cozinha: comanda })
        .eq("deposito_id", depositoId).select("deposito_id");
      if (error) throw new Error(error.code === "42501" ? MSG_SEM_PERMISSAO : error.message);
      if (!data?.length) throw new Error(MSG_SEM_PERMISSAO);
      toast.success("Configurações do pedido salvas");
      void qc.invalidateQueries({ queryKey: ["empresa_config_pedido"] });
      void qc.invalidateQueries({ queryKey: ["empresa_config"] });
      void qc.invalidateQueries({ queryKey: ["catalogo-opcoes"] });
    } catch (e) { falhou(e); } finally { setSalvando(false); }
  }

  return (
    <Card>
      <CardHeader><CardTitle>Pedido e cozinha</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        {consulta.isError && (
          <div className="flex flex-wrap items-center gap-2">
            <ErroEmLinha erro={(consulta.error as Error).message} />
            <Button variant="outline" className="h-11" onClick={() => void consulta.refetch()}>Tentar de novo</Button>
          </div>
        )}
        <div className="space-y-2">
          <Label id="regra-sabores-rotulo">Pizza meio a meio cobra</Label>
          <RadioGroup aria-labelledby="regra-sabores-rotulo" value={regra} onValueChange={(v) => setRegra(v === "media" ? "media" : "maior")}>
            <label className="flex min-h-11 items-center gap-2 text-sm cursor-pointer">
              <RadioGroupItem value="maior" id="regra-sabores-maior" /> o sabor mais caro
            </label>
            <label className="flex min-h-11 items-center gap-2 text-sm cursor-pointer">
              <RadioGroupItem value="media" id="regra-sabores-media" /> a média dos sabores
            </label>
          </RadioGroup>
        </div>
        <label className="flex min-h-11 items-center gap-2 text-sm cursor-pointer">
          <Switch checked={comanda} onCheckedChange={setComanda} /> Imprimir comanda da cozinha
        </label>
        <p className="text-xs text-muted-foreground">Vão para a comanda os itens das categorias marcadas com "Vai para a cozinha" (menu Categorias).</p>
        <ErroEmLinha erro={erro} />
        <div className="flex justify-end">
          <Button className="h-11" disabled={salvando || consulta.isLoading} onClick={() => void salvar()}>
            {salvando ? "Salvando..." : "Salvar"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
