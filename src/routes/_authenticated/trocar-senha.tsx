import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "sonner";
import { trocarSenhaPropria } from "@/lib/usuarios.functions";
import { useAuth } from "@/hooks/useAuth";
import { PasswordInput } from "@/components/PasswordInput";
import { useQueryClient } from "@tanstack/react-query";

export const Route = createFileRoute("/_authenticated/trocar-senha")({
  head: () => ({ meta: [{ title: "Trocar senha" }] }),
  component: TrocarSenhaPage,
});

function TrocarSenhaPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { profile, refetchProfile } = useAuth();
  const trocar = useServerFn(trocarSenhaPropria);
  const [p1, setP1] = useState("");
  const [p2, setP2] = useState("");
  const [loading, setLoading] = useState(false);

  const isStaff = (profile?.roles ?? []).some((r) => ["admin", "manager", "staff"].includes(r));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (p1 !== p2) return toast.error("As senhas não coincidem");
    setLoading(true);
    try {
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
