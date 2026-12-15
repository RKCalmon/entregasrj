import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, MapPin, UserPlus } from "lucide-react";
import { PasswordInput } from "@/components/PasswordInput";
import logoEntregas from "@/assets/logo-entregas-preta-fundo-transparente.png.asset.json";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { appMessage } from "@/components/AppMessage";
import { useEmpresa } from "@/hooks/useEmpresa";
import { useServerFn } from "@tanstack/react-start";
import { entrarComCandidato, resolverLoginIdentificador, type CandidatoLogin } from "@/lib/auth-login.functions";
import { erroSenhaCadastro } from "@/lib/cadastro-senha";
import { cadastrarClientePublico } from "@/lib/cadastro-publico.functions";
import { listarPortalPedidoDados } from "@/lib/portal-publico.functions";
import { DocumentoInput } from "@/components/DocumentoInput";
import { EnderecoFields, emptyEndereco, type EnderecoData } from "@/components/EnderecoFields";
import { formatCPF, formatPhone, isValidCPF, onlyDigits } from "@/lib/validators";
import { limparDepositoSelecionado } from "@/hooks/depositoStore";
import { useDistanciasDepositos, formatarKm } from "@/hooks/useDistanciasDepositos";
import { useTelefoneCadastro } from "@/hooks/useTelefoneCadastro";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Entregas.net.br" },
      { name: "description", content: "Acesse o sistema de gestão de Entregas" },
      { property: 'og:title', content: 'Entregas.net.br — Acesso' },
      { property: 'og:description', content: 'Entre com seu CPF ou telefone para acessar pedidos e entregas.' },
      { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' },
    ],
  }),
  component: AuthPage,
});

const emptyCadastro = {
  senha: "", confirmarSenha: "",
  nome: "", cpf: "", telefone: "", whatsapp: "", email: "",
  ponto_referencia: "", ...emptyEndereco,
};

function AuthPage() {
  const navigate = useNavigate();
  const { data: empresa } = useEmpresa();
  const resolver = useServerFn(resolverLoginIdentificador);
  const entrarServidor = useServerFn(entrarComCandidato);
  const cadastrar = useServerFn(cadastrarClientePublico);
  const [loading, setLoading] = useState(false);
  const [candidatos, setCandidatos] = useState<CandidatoLogin[]>([]);
  const [identificador, setIdentificador] = useState("");
  const [password, setPassword] = useState("");
  const [openCadastro, setOpenCadastro] = useState(false);
  const [savingCad, setSavingCad] = useState(false);
  const [semCadastro, setSemCadastro] = useState("");
  const [cad, setCad] = useState({ ...emptyCadastro });
  const [depSlug, setDepSlug] = useState("");
  const [linkSlug, setLinkSlug] = useState<string>("");
  const [depositos, setDepositos] = useState<Array<{ id: string; nome: string; slug: string }>>([]);
  const [depositosPub, setDepositosPub] = useState<Array<{
    id: string; nome: string; slug: string; logo_url: string | null;
    endereco: { cep: string | null; logradouro: string | null; numero: string | null; bairro: string | null; cidade: string | null; uf: string | null } | null;
  }>>([]);
  const [marca, setMarca] = useState<{ nome: string; logo_url: string | null; slogan: string | null } | null>(null);
  const dadosPublicos = useServerFn(listarPortalPedidoDados);
  const depListRef = useRef<HTMLDivElement>(null);
  const telefoneCadastro = useTelefoneCadastro(depSlug, cad.telefone, openCadastro);

  // Slug do estabelecimento informado no link (?d=slug) — o cadastro vai para ele
  useEffect(() => {
    if (typeof window === "undefined") return;
    const s = new URLSearchParams(window.location.search).get("d") ?? "";
    if (s) {
      setLinkSlug(s);
      setDepSlug(s);
    }
  }, []);

  useEffect(() => {
    supabase
      .from("depositos")
      .select("id, nome, slug")
      .eq("ativo", true)
      .order("nome")
      .then(({ data }) => {
        const lista = (data ?? []) as Array<{ id: string; nome: string; slug: string }>;
        setDepositos(lista);
        if (lista.length === 1) setDepSlug(lista[0].slug);
      });
  }, []);


  // Nome / logomarca / slogan do estabelecimento informado no link (?d=slug)
  useEffect(() => {
    const slug =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("d") ?? undefined
        : undefined;
    dadosPublicos({ data: { slug } })
      .then((res: any) => {
        const d = res?.deposito;
        if (d) setMarca({ nome: d.nome, logo_url: d.logo_url ?? null, slogan: d.slogan ?? null });
        if (Array.isArray(res?.depositos)) setDepositosPub(res.depositos);
      })
      .catch(() => {});
  }, [dadosPublicos]);

  const empresaNome =
    marca?.nome || empresa?.nome_fantasia || empresa?.razao_social || "";
  const empresaLogo = marca?.logo_url || empresa?.logo_url || null;
  const empresaSlogan =
    marca?.slogan || (empresa as any)?.slogan || "";

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) navigate({ to: "/" });
    });
  }, [navigate]);

  // O login termina no servidor (escolha opaca + senha); o navegador só recebe a sessão.
  async function entrarComToken(token: string, senha: string) {
    try {
      const sessao = await entrarServidor({ data: { token, senha } });
      const { error } = await supabase.auth.setSession(sessao);
      if (error) throw error;
    } catch (err: any) {
      appMessage.error(err?.message || "CPF/celular ou senha incorretos. Verifique e tente novamente.");
      return false;
    }
    navigate({ to: "/" });
    return true;
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      limparDepositoSelecionado();
      const res = await resolver({ data: { identificador } });
      // O mesmo celular pode pertencer a mais de um cadastro: o usuário escolhe o seu.
      if (res.candidatos.length > 1) {
        setCandidatos(res.candidatos);
        return;
      }
      await entrarComToken(res.candidatos[0].token, password);
    } catch (err: any) {
      const msg = err?.message || "";
      if (msg.includes("não encontrado")) {
        setSemCadastro(onlyDigits(identificador));
      } else {
        appMessage.error(msg || "Não foi possível entrar no sistema.");
      }
    } finally {
      setLoading(false);
    }
  }

  async function escolherCandidato(c: CandidatoLogin) {
    setCandidatos([]);
    setLoading(true);
    try {
      await entrarComToken(c.token, password);
    } finally {
      setLoading(false);
    }
  }

  async function handleCadastro() {
    if (telefoneCadastro.bloqueado) return appMessage.error(telefoneCadastro.mensagem);
    if (!cad.nome.trim()) return appMessage.error("Informe o seu nome completo.");
    if (cad.cpf && !isValidCPF(cad.cpf)) return appMessage.error("CPF inválido. Confira os números digitados.");
    if (!cad.cpf && onlyDigits(cad.telefone).length < 10 && onlyDigits(cad.whatsapp).length < 10) {
      return appMessage.error("Informe um celular (DDD + número) para o seu acesso.");
    }
    if (!linkSlug && depositos.length > 1 && !depSlug) {
      // Mantém o cadastro aberto com os dados digitados e leva o cliente até a lista de estabelecimentos.
      depListRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      return appMessage.error("Selecione o estabelecimento onde deseja se cadastrar.");
    }
    const erroSenha = erroSenhaCadastro(cad.senha, cad.confirmarSenha);
    if (erroSenha) return appMessage.error(erroSenha);
    setSavingCad(true);
    try {
      const res: any = await cadastrar({
        data: {
          nome: cad.nome,
          senha: cad.senha,
          cpf: onlyDigits(cad.cpf) || undefined,
          telefone: onlyDigits(cad.telefone) || undefined,
          whatsapp: onlyDigits(cad.whatsapp) || undefined,
          email: cad.email || undefined,
          cep: onlyDigits(cad.cep) || undefined,
          logradouro: cad.logradouro || undefined,
          numero: cad.numero || undefined,
          complemento: cad.complemento || undefined,
          bairro: cad.bairro || undefined,
          cidade: cad.cidade || undefined,
          uf: cad.uf || undefined,
          ponto_referencia: cad.ponto_referencia || undefined,
          deposito_slug: depSlug || undefined,
        },
      });
      appMessage.success(
        res?.novaConta === false
          ? "Cadastro realizado! Você já tinha conta no sistema, então continue usando a sua senha atual para entrar."
          : "Cadastro realizado! Entre usando a senha que você escolheu.",
      );
      setOpenCadastro(false);
      setCad({ ...emptyCadastro });
      setIdentificador(cad.cpf ? formatCPF(cad.cpf) : formatPhone(cad.telefone || cad.whatsapp));
    } catch (e: any) {
      appMessage.error(e?.message || "Não foi possível concluir o cadastro. Tente novamente.");
    } finally {
      setSavingCad(false);
    }
  }

  const enderecoValue: EnderecoData = {
    cep: cad.cep, logradouro: cad.logradouro, numero: cad.numero,
    complemento: cad.complemento, bairro: cad.bairro, cidade: cad.cidade, uf: cad.uf,
  };

  // Distância do cliente até cada estabelecimento: usa o endereço digitado no
  // cadastro; enquanto ele não preenche, usa a localização atual do navegador.
  const enderecoCadastro =
    cad.logradouro || cad.cep
      ? {
          cep: cad.cep || null, logradouro: cad.logradouro || null, numero: cad.numero || null,
          bairro: cad.bairro || null, cidade: cad.cidade || null, uf: cad.uf || null,
        }
      : null;
  const { distancias, carregando: carregandoDist } = useDistanciasDepositos(
    openCadastro && !linkSlug ? depositosPub : [],
    enderecoCadastro,
  );
  const depositosOrdenados = useMemo(
    () =>
      [...depositosPub].sort(
        (a, b) =>
          (distancias[a.id] ?? Number.POSITIVE_INFINITY) -
          (distancias[b.id] ?? Number.POSITIVE_INFINITY),
      ),
    [depositosPub, distancias],
  );

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4 relative overflow-hidden">
      <div className="absolute inset-x-0 top-0 h-px bg-primary/60" />
      <div className="w-full max-w-md">
        <div className="flex flex-col items-center mb-6">
          <img
            src={empresaLogo || logoEntregas.url}
            alt={empresaNome || "Logomarca"}
            className="h-40 w-40 object-contain sm:h-[250px] sm:w-[250px]"
          />
          {empresaNome ? <h1 className="mt-4 text-2xl text-foreground">{empresaNome}</h1> : null}
          {empresaSlogan ? <p className="text-sm text-muted-foreground">{empresaSlogan}</p> : null}
        </div>

        <Card className="border-border shadow-elegant">
          <CardHeader>
            <CardTitle>Acessar o sistema</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleLogin} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="login-id">CPF ou Celular</Label>
                <Input
                  id="login-id"
                  autoComplete="username"
                  required
                  placeholder="Seu CPF ou celular"
                  value={identificador}
                  onChange={(e) => setIdentificador(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="login-pass">Senha</Label>
                <PasswordInput id="login-pass" autoComplete="current-password" required
                  value={password} onChange={(e) => setPassword(e.target.value)} />
              </div>
              <Button type="submit" className="h-11 w-full" disabled={loading}>
                {loading ? "Entrando..." : "Entrar"}
              </Button>
            </form>

            <div className="mt-4 pt-4 border-t text-center space-y-3">
              <p className="text-sm text-muted-foreground">Ainda não é cliente?</p>
              <Button
                type="button"
                variant="outline"
                className="h-11 w-full"
                onClick={() => setOpenCadastro(true)}
              >
                <UserPlus className="h-4 w-4 mr-2" /> Cadastre-se aqui
              </Button>
            </div>

            <p className="text-xs text-muted-foreground text-center mt-4">
              <Link to="/" className="hover:text-primary">← Voltar</Link>
            </p>
          </CardContent>
        </Card>
      </div>

      <Dialog open={openCadastro} onOpenChange={setOpenCadastro}>
        <DialogContent
          className="max-w-2xl max-h-[90vh] overflow-y-auto"
          onPointerDownOutside={(e) => e.preventDefault()}
          onInteractOutside={(e) => e.preventDefault()}
          onEscapeKeyDown={(e) => e.preventDefault()}
        >
          <DialogHeader>
            <DialogTitle>Novo cliente</DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            {linkSlug ? (
              <div className="space-y-2">
                <Label>Estabelecimento</Label>
                <div className="rounded-md border bg-muted/40 px-3 py-2 text-sm">
                  {depositos.find((d) => d.slug === linkSlug)?.nome ?? marca?.nome ?? linkSlug}
                </div>
                <p className="text-xs text-muted-foreground">
                  Você está se cadastrando pelo link deste estabelecimento.
                </p>
              </div>
            ) : depositos.length > 1 ? (
              <div className="space-y-2" ref={depListRef}>
                <Label>Estabelecimento *</Label>
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {depositosOrdenados.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => setDepSlug(d.slug)}
                      className={`w-full flex items-center gap-3 rounded-md border px-3 py-2 text-left transition-colors ${
                        depSlug === d.slug
                          ? "border-primary bg-primary/10"
                          : "border-border hover:border-primary/50"
                      }`}
                    >
                      {d.logo_url ? (
                        <img
                          src={d.logo_url}
                          alt={`Logomarca do estabelecimento ${d.nome}`}
                          className="h-9 w-9 rounded object-contain border border-border"
                        />
                      ) : null}
                      <span className="flex-1 min-w-0">
                        <span className="block text-sm font-semibold truncate">{d.nome}</span>
                        <span className="flex items-center gap-1 text-xs text-muted-foreground">
                          <MapPin className="h-3 w-3" />
                          {distancias[d.id] != null
                            ? `${formatarKm(distancias[d.id]!)} de você`
                            : carregandoDist
                              ? "Calculando distância..."
                              : "Distância indisponível"}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">
                  Estabelecimentos ordenados do mais próximo para o mais distante.
                </p>
              </div>
            ) : null}

            <div className="grid grid-cols-12 gap-3">
              <div className="col-span-12 md:col-span-7 space-y-2">
                <Label>Nome completo *</Label>
                <Input value={cad.nome} onChange={(e) => setCad({ ...cad, nome: e.target.value })} />
              </div>
              <div className="col-span-12 md:col-span-5 space-y-2">
                <Label>CPF (opcional)</Label>
                <DocumentoInput
                  kind="cpf"
                  value={cad.cpf}
                  onChange={(e) => setCad({ ...cad, cpf: formatCPF(e.target.value) })}
                  placeholder="000.000.000-00"
                />
              </div>
              <div className="col-span-12 sm:col-span-6 space-y-2">
                <Label>Telefone</Label>
                <Input aria-label="Telefone do cadastro" inputMode="tel" value={formatPhone(cad.telefone)} onChange={(e) => setCad({ ...cad, telefone: e.target.value })} />
              </div>
              <div className="col-span-12 sm:col-span-6 space-y-2">
                <Label>WhatsApp</Label>
                <Input value={formatPhone(cad.whatsapp)} onChange={(e) => setCad({ ...cad, whatsapp: e.target.value })} />
              </div>
              <div className="col-span-12 space-y-2">
                <Label>E-mail (opcional)</Label>
                <Input type="email" value={cad.email} onChange={(e) => setCad({ ...cad, email: e.target.value })} />
              </div>
            </div>

            {telefoneCadastro.mensagem && <p role="alert" className="text-sm text-destructive">{telefoneCadastro.mensagem}</p>}
            <div>
              <h3 className="text-sm font-semibold mb-2">Endereço</h3>
              <EnderecoFields value={enderecoValue} onChange={(v) => setCad({ ...cad, ...v })} />
            </div>

            <div className="space-y-2">
              <Label>Ponto de Referência</Label>
              <Textarea rows={2} value={cad.ponto_referencia}
                onChange={(e) => setCad({ ...cad, ponto_referencia: e.target.value })}
                placeholder="Ex: próximo à padaria, portão azul..." />
            </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label htmlFor="cad-senha">Senha (mínimo 6 caracteres)</Label>
                    <PasswordInput id="cad-senha" autoComplete="new-password" value={cad.senha} onChange={(e) => setCad({ ...cad, senha: e.target.value })} />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="cad-confirmar-senha">Confirmar senha</Label>
                    <PasswordInput id="cad-confirmar-senha" autoComplete="new-password" value={cad.confirmarSenha} onChange={(e) => setCad({ ...cad, confirmarSenha: e.target.value })} />
                  </div>
                </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpenCadastro(false)} disabled={savingCad}>Cancelar</Button>
            <Button onClick={handleCadastro} disabled={savingCad || telefoneCadastro.bloqueado}>
              {savingCad ? "Cadastrando..." : "Cadastrar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!semCadastro} onOpenChange={(o) => !o && setSemCadastro("")}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Telefone não cadastrado</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Esse telefone não está cadastrado. Deseja fazer o cadastro?
          </p>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setSemCadastro("");
                setIdentificador("");
              }}
            >
              NÃO
            </Button>
            <Button
              onClick={() => {
                setCad({ ...emptyCadastro, telefone: semCadastro, whatsapp: semCadastro });
                setSemCadastro("");
                setOpenCadastro(true);
              }}
            >
              SIM
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={candidatos.length > 0} onOpenChange={(o) => !o && setCandidatos([])}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Qual é o seu cadastro?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Este celular está cadastrado em mais de um nome. Escolha o seu para continuar e,
            em seguida, o estabelecimento que você deseja acessar.
          </p>
          <div className="space-y-2">
            {candidatos.map((c) => (
              <Button
                key={c.token}
                type="button"
                variant="outline"
                className="h-auto min-h-14 w-full justify-between whitespace-normal py-2"
                disabled={loading}
                onClick={() => escolherCandidato(c)}
              >
                <span className="min-w-0 break-words text-left">
                  <span className="block font-semibold">{c.nome || "Cliente"}</span>
                  <span className="block text-xs text-muted-foreground">{c.loja}</span>
                </span>
                <ArrowRight className="h-4 w-4" />
              </Button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
