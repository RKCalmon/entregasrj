import { DocumentoInput } from "@/components/DocumentoInput";
import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Beer } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import { formatCPF, isValidCPF, onlyDigits } from "@/lib/validators";
import { useEmpresa } from "@/hooks/useEmpresa";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Acessar — Gestão Depósito & Lanchonete" },
      { name: "description", content: "Acesse o sistema de gestão do depósito de bebidas e lanchonete." },
    ],
  }),
  component: AuthPage,
});

// CPF -> synthetic email used internally by Supabase Auth
const cpfToEmail = (cpf: string) => `${onlyDigits(cpf)}@gestao.local`;

function AuthPage() {
  const navigate = useNavigate();
  const { data: empresa } = useEmpresa();
  const [loading, setLoading] = useState(false);
  const [cpf, setCpf] = useState("");
  const [password, setPassword] = useState("");
  const [nome, setNome] = useState("");
  const empresaNome = empresa?.nome_fantasia || empresa?.razao_social || "Gestão Total";

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) navigate({ to: "/" });
    });
  }, [navigate]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    if (!isValidCPF(cpf)) return toast.error("CPF inválido");
    setLoading(true);
    const { error } = await supabase.auth.signInWithPassword({
      email: cpfToEmail(cpf),
      password,
    });
    setLoading(false);
    if (error) return toast.error("CPF ou senha incorretos");
    toast.success("Bem-vindo!");
    navigate({ to: "/" });
  }

  async function handleSignup(e: React.FormEvent) {
    e.preventDefault();
    if (!nome.trim()) return toast.error("Informe o nome");
    if (!isValidCPF(cpf)) return toast.error("CPF inválido");
    if (password.length < 6) return toast.error("Senha mínima de 6 caracteres");
    setLoading(true);
    const { error } = await supabase.auth.signUp({
      email: cpfToEmail(cpf),
      password,
      options: {
        emailRedirectTo: window.location.origin,
        data: { nome, cpf: onlyDigits(cpf) },
      },
    });
    setLoading(false);
    if (error) return toast.error(error.message);
    toast.success("Conta criada! Você já pode entrar.");
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4" style={{ background: "var(--gradient-subtle)" }}>
      <div className="w-full max-w-md">
        <div className="flex flex-col items-center mb-6">
          {empresa?.logo_url ? (
            <img src={empresa.logo_url} alt={empresaNome} className="h-16 w-16 rounded-xl object-contain bg-white border" />
          ) : (
            <div className="h-14 w-14 rounded-xl flex items-center justify-center text-primary-foreground" style={{ background: "var(--gradient-primary)" }}>
              <Beer className="h-7 w-7" />
            </div>
          )}
          <h1 className="mt-3 text-2xl font-bold tracking-tight">{empresaNome}</h1>
          <p className="text-sm text-muted-foreground">Depósito de Bebidas & Lanchonete</p>
        </div>

        <Card className="shadow-lg">
          <CardHeader>
            <CardTitle>Acessar o sistema</CardTitle>
            <CardDescription>
              Entre com seu CPF e senha.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Tabs defaultValue="login">
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="login">Entrar</TabsTrigger>
                <TabsTrigger value="signup">Cadastrar</TabsTrigger>
              </TabsList>

              <TabsContent value="login">
                <form onSubmit={handleLogin} className="space-y-4 mt-4">
                  <div className="space-y-2">
                    <Label htmlFor="login-cpf">CPF</Label>
                    <DocumentoInput id="login-cpf" autoComplete="username" required kind="cpf"
                      placeholder="000.000.000-00"
                      value={cpf} onChange={(e) => setCpf(formatCPF(e.target.value))} />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="login-pass">Senha</Label>
                    <Input id="login-pass" type="password" autoComplete="current-password" required
                      value={password} onChange={(e) => setPassword(e.target.value)} />
                  </div>
                  <Button type="submit" className="w-full" disabled={loading}>
                    {loading ? "Entrando..." : "Entrar"}
                  </Button>
                </form>
              </TabsContent>

              <TabsContent value="signup">
                <form onSubmit={handleSignup} className="space-y-4 mt-4">
                  <div className="space-y-2">
                    <Label htmlFor="signup-nome">Nome completo</Label>
                    <Input id="signup-nome" required value={nome} onChange={(e) => setNome(e.target.value)} />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="signup-cpf">CPF</Label>
                    <DocumentoInput id="signup-cpf" required kind="cpf"
                      placeholder="000.000.000-00"
                      value={cpf} onChange={(e) => setCpf(formatCPF(e.target.value))} />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="signup-pass">Senha</Label>
                    <Input id="signup-pass" type="password" required minLength={6}
                      value={password} onChange={(e) => setPassword(e.target.value)} />
                  </div>
                  <Button type="submit" className="w-full" disabled={loading}>
                    {loading ? "Criando..." : "Criar conta"}
                  </Button>
                  <p className="text-xs text-muted-foreground text-center">
                    A conta com CPF <span className="font-mono">125.532.447-38</span> torna-se Diretor (Master) automaticamente.
                  </p>
                </form>
              </TabsContent>
            </Tabs>
            <p className="text-xs text-muted-foreground text-center mt-4">
              <Link to="/" className="hover:text-primary">← Voltar</Link>
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
