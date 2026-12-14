import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "sonner";
import { erroCriacaoAcesso } from "@/lib/cadastro-senha";
import { trocarSenhaPropria } from "@/lib/usuarios.functions";
import { useAuth } from "@/hooks/useAuth";
import { ehNivelDeEquipe } from "@/lib/acesso.shared";
import { PasswordInput } from "@/components/PasswordInput";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/_authenticated/trocar-senha")({
  head: () => ({ meta: [
    { title: "Trocar senha — Entregas.net.br" },
    { name: "description", content: "Altere sua senha de acesso com segurança." },
    { property: "og:title", content: "Trocar senha — Entregas.net.br" },
    { property: "og:description", content: "Defina uma nova senha para sua conta no Entregas." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: TrocarSenhaPage,
});

function TrocarSenhaPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { profile, refetchProfile, nivel, isMaster } = useAuth();
  const trocar = useServerFn(trocarSenhaPropria);
  const [atual, setAtual] = useState("");
  const [p1, setP1] = useState("");
  const [p2, setP2] = useState("");
  const [loading, setLoading] = useState(false);

  // Regra forte para equipe e Master (o servidor confere de novo, por cadastro de funcionário ativo).
  const isStaff = isMaster || ehNivelDeEquipe(nivel);

  function validarLocal(p: string): string | null {
    if (isStaff) {
      if (p.length < 8) return "A senha deve ter no mínimo 8 caracteres.";
      if (!/[A-Z]/.test(p)) return "A senha deve conter ao menos uma letra maiúscula.";
      if (!/[a-z]/.test(p) && !/\d/.test(p)) return "A senha deve ser alfanumérica (letras e números).";
      if (!/[^A-Za-z0-9]/.test(p)) return "A senha deve conter ao menos um caractere especial.";
    } else if (p.length < 6) {
      return "A senha deve ter no mínimo 6 caracteres.";
    }
    return null;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (p1 !== p2) return toast.error("As senhas não coincidem");
    const erroLocal = validarLocal(p1);
    if (erroLocal) return toast.error(erroLocal);
    setLoading(true);
    try {
      // A troca acontece na sessão do próprio usuário (não pela API admin),
      // para que a sessão continue válida e o fluxo siga adiante.
      const { error } = await supabase.auth.updateUser({ password: p1, current_password: atual });
      if (error) throw new Error(error.code === "weak_password" ? erroCriacaoAcesso(error) : "Não foi possível trocar a senha. Confira a senha atual e os requisitos da nova senha.");
      await trocar({ data: { novaSenha: p1 } });
      toast.success("Senha alterada com sucesso");
      await refetchProfile?.();
      qc.invalidateQueries();
      navigate({ to: "/" });
    } catch (err: any) {
      toast.error(err.message ?? "Erro ao trocar senha");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="max-w-md mx-auto">
      <Card>
        <CardHeader>
          <CardTitle>Trocar senha</CardTitle>
          <CardDescription>
            {profile?.must_change_password
              ? "É necessário definir uma nova senha antes de continuar."
              : "Defina uma nova senha de acesso."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="senha-atual">Senha atual</Label>
              <PasswordInput id="senha-atual" autoComplete="current-password" value={atual} onChange={(e) => setAtual(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label>Nova senha</Label>
              <PasswordInput value={p1} onChange={(e) => setP1(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label>Confirmar senha</Label>
              <PasswordInput value={p2} onChange={(e) => setP2(e.target.value)} required />
            </div>
            <div className="text-xs text-muted-foreground rounded-md bg-muted p-3">
              {isStaff ? (
                <>
                  Requisitos: mínimo de 8 caracteres, conter letras e números,
                  pelo menos uma <strong>letra maiúscula</strong> e um <strong>caractere especial</strong>.
                </>
              ) : (
                <>Mínimo de 6 caracteres.</>
              )}
            </div>
            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? "Salvando..." : "Salvar nova senha"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
