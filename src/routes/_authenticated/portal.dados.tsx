import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { useDepositoAtual } from "@/hooks/useDepositoAtual";
import { buscarClienteDoUsuario } from "@/lib/meu-cliente";
import { buscarFuncionarioDoUsuario } from "@/lib/meu-funcionario";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatCPF, formatPhone } from "@/lib/validators";
import { BackToPortal } from "@/components/BackToPortal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Pencil, Save, X } from "lucide-react";
import { appMessage } from "@/components/AppMessage";
import { salvarMeuCadastro } from "@/lib/cliente-cadastro.functions";
import { cadastroClienteSchema, type CadastroClienteForm } from "@/lib/cliente-cadastro.shared";

export const Route = createFileRoute("/_authenticated/portal/dados")({
  head: () => ({ meta: [
    { title: "Meus dados — Entregas.net.br" },
    { name: "description", content: "Consulte e atualize seus dados cadastrais no Entregas.net.br." },
    { property: "og:title", content: "Meus dados — Entregas.net.br" },
    { property: "og:description", content: "Consulte e atualize seus dados cadastrais." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: MeusDados,
});

function MeusDados() {
  const { user } = useAuth();
  const { depositoId } = useDepositoAtual();
  const qc = useQueryClient();
  const salvar = useServerFn(salvarMeuCadastro);
  const [form, setForm] = useState<CadastroClienteForm | null>(null);
  const [salvando, setSalvando] = useState(false);

  const { data: cliente, isLoading } = useQuery({
    queryKey: ["meu-cliente", user?.id, depositoId],
    enabled: !!user?.id && !!depositoId,
    queryFn: () => user ? buscarClienteDoUsuario(user.id, user.email, "*", depositoId) : null,
  });

  // Quem não é cliente (ex.: entregador) tem o cadastro na equipe.
  const { data: funcionario, isLoading: carregandoFuncionario } = useQuery({
    queryKey: ["meu-funcionario", user?.id, depositoId],
    enabled: !!user?.id && !!depositoId && !isLoading && !cliente?.id,
    queryFn: () => user ? buscarFuncionarioDoUsuario(user.id, user.email, depositoId) : null,
  });

  if (isLoading || (!cliente?.id && carregandoFuncionario)) {
    return <p className="text-sm text-muted-foreground">Carregando...</p>;
  }
  if (!cliente?.id && funcionario?.id) return <DadosFuncionario f={funcionario} />;
  if (!cliente?.id) return <p className="text-sm text-muted-foreground">Cadastro não encontrado. Procure o atendente.</p>;

  const c: any = cliente;
  const endereco = [c.logradouro, c.numero, c.complemento, c.bairro, c.cidade, c.uf]
    .filter(Boolean)
    .join(", ");

  function editar() {
    setForm(Object.fromEntries(campos.map(([campo]) => [campo, c[campo] ?? ""])) as CadastroClienteForm);
  }

  async function salvarDados(e: React.FormEvent) {
    e.preventDefault();
    if (!form || salvando) return;
    const validacao = cadastroClienteSchema.safeParse(form);
    if (!validacao.success) {
      appMessage.error(validacao.error.issues[0]?.message ?? "Confira os dados informados.");
      return;
    }
    setSalvando(true);
    try {
      const resultado = await salvar({ data: form });
      await qc.invalidateQueries();
      setForm(null);
      appMessage.success(resultado.alterado ? "Seus dados foram atualizados em todos os estabelecimentos onde você está cadastrado, e todos foram avisados." : "Nenhum dado foi alterado.");
    } catch (error) {
      appMessage.error(error instanceof Error ? error.message : "Não foi possível salvar seus dados. Tente novamente.");
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-bold">Meus dados</h1>
        {!form && <Button variant="outline" onClick={editar}><Pencil className="h-4 w-4" /> Editar dados</Button>}
      </div>
      <BackToPortal />
      {form ? (
        <form onSubmit={salvarDados} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {campos.map(([campo, label]) => (
              <div key={campo} className={campo === "nome" || campo === "logradouro" || campo === "ponto_referencia" ? "sm:col-span-2 space-y-1.5" : "space-y-1.5"}>
                <Label htmlFor={`cliente-${campo}`}>{label}</Label>
                <Input id={`cliente-${campo}`} value={form[campo]} disabled={salvando}
                  type={campo === "email" ? "email" : campo === "telefone" || campo === "whatsapp" ? "tel" : "text"}
                  maxLength={campo === "uf" ? 2 : 300}
                  onChange={e => setForm({ ...form, [campo]: e.target.value })} />
              </div>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" disabled={salvando} onClick={() => setForm(null)}><X className="h-4 w-4" /> Cancelar</Button>
            <Button type="submit" disabled={salvando}><Save className="h-4 w-4" /> {salvando ? "Salvando..." : "Salvar alterações"}</Button>
          </div>
        </form>
      ) : (
      <Card>
        <CardHeader><CardTitle className="text-base">Informações</CardTitle></CardHeader>
        <CardContent className="space-y-3 text-sm">
          <Linha label="Nome" value={c.nome} />
          <Linha label="CPF" value={c.cpf ? formatCPF(c.cpf) : "—"} />
          <Linha label="Telefone" value={c.telefone ? formatPhone(c.telefone) : "—"} />
          <Linha label="WhatsApp" value={c.whatsapp ? formatPhone(c.whatsapp) : "—"} />
          <Linha label="E-mail (opcional)" value={c.email || "—"} />
          <Linha label="Endereço" value={endereco || "—"} />
          <Linha label="Ponto de Referência" value={c.ponto_referencia || "—"} />
        </CardContent>
      </Card>
      )}
    </div>
  );
}

const campos: [keyof CadastroClienteForm, string][] = [
  ["nome", "Nome"], ["telefone", "Telefone"], ["whatsapp", "WhatsApp"], ["email", "E-mail (opcional)"],
  ["cep", "CEP"], ["logradouro", "Endereço"], ["numero", "Número"], ["complemento", "Complemento"],
  ["bairro", "Bairro"], ["cidade", "Cidade"], ["uf", "UF"], ["ponto_referencia", "Ponto de referência"],
];

function Linha({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="font-medium break-words">{value}</p>
    </div>
  );
}

/** Cadastro da equipe (ex.: entregador) no portal: somente leitura. */
function enderecoFuncionario(f: any): string {
  return [f.logradouro, f.numero, f.complemento, f.bairro, f.cidade, f.uf]
    .filter(Boolean).join(", ");
}
function DadosFuncionario({ f }: { f: any }) {
  const cargo = f.cargos?.nome || "—";
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">Meus dados</h1>
      <BackToPortal />
      <Card>
        <CardHeader><CardTitle className="text-base">Informações</CardTitle></CardHeader>
        <CardContent className="space-y-3 text-sm">
          <Linha label="Nome" value={f.nome || "—"} />
          <Linha label="Função" value={cargo} />
          <Linha label="CPF" value={f.cpf ? formatCPF(f.cpf) : "—"} />
          <Linha label="Telefone" value={f.telefone ? formatPhone(f.telefone) : "—"} />
          <Linha label="WhatsApp" value={f.whatsapp ? formatPhone(f.whatsapp) : "—"} />
          <Linha label="Endereço" value={enderecoFuncionario(f) || "—"} />
        </CardContent>
      </Card>
      <p className="text-xs text-muted-foreground">
        Para alterar seus dados, procure o gerente ou o diretor do estabelecimento.
      </p>
    </div>
  );
}
