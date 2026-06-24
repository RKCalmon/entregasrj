import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Beer } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "sonner";
import { useEmpresa } from "@/hooks/useEmpresa";
import { useServerFn } from "@tanstack/react-start";
import { resolverLoginIdentificador } from "@/lib/auth-login.functions";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Acessar — Gestão Depósito & Lanchonete" },
      { name: "description", content: "Acesse o sistema de gestão do depósito de bebidas e lanchonete." },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const { data: empresa } = useEmpresa();
  const resolver = useServerFn(resolverLoginIdentificador);
  const [loading, setLoading] = useState(false);
  const [identificador, setIdentificador] = useState("");
  const [password, setPassword] = useState("");
  const empresaNome = empresa?.nome_fantasia || empresa?.razao_social || "Gestão Total";

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) navigate({ to: "/" });
    });
  }, [navigate]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const { email } = await resolver({ data: { identificador } });
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        toast.error("Identificador ou senha incorretos");
        return;
      }
      toast.success("Bem-vindo!");
      navigate({ to: "/" });
    } catch (err: any) {
      toast.error(err?.message || "Não foi possível entrar");
    } finally {
      setLoading(false);
    }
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
              Clientes podem entrar com CPF ou celular. Equipe (Diretor, Gerente, Caixa, etc.) entra com CPF.
            </CardDescription>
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
                <Input id="login-pass" type="password" autoComplete="current-password" required
                  value={password} onChange={(e) => setPassword(e.target.value)} />
              </div>
              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? "Entrando..." : "Entrar"}
              </Button>
            </form>
            <p className="text-xs text-muted-foreground text-center mt-4">
              <Link to="/" className="hover:text-primary">← Voltar</Link>
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
