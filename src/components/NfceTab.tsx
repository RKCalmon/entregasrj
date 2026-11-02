import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { cancelarNfce } from "@/lib/nfce.functions";

export function NfceTab({ depositoId, empresa }: { depositoId: string | null; empresa: any }) {
  const qc = useQueryClient();
  const cancelar = useServerFn(cancelarNfce);
  const [habilitado, setHabilitado] = useState(false);
  const [ambiente, setAmbiente] = useState("homologacao");
  const [ie, setIe] = useState("");

  useEffect(() => {
    if (!empresa) return;
    setHabilitado(!!empresa.nfce_habilitado);
    setAmbiente(empresa.nfce_ambiente ?? "homologacao");
    setIe(empresa.inscricao_estadual ?? "");
  }, [empresa]);

  const { data: notas = [] } = useQuery({
    queryKey: ["nfce_notas", depositoId],
    enabled: !!depositoId,
    queryFn: async () => {
      const { data } = await supabase.from("nfce_notas").select("*").eq("deposito_id", depositoId!).order("created_at", { ascending: false }).limit(50);
      return data ?? [];
    },
  });

  async function salvar(patch: any) {
    const { error } = await supabase.from("empresa_config").update(patch).eq("deposito_id", depositoId!);
    if (error) return toast.error("Erro ao salvar: " + error.message);
    qc.invalidateQueries({ queryKey: ["empresa_config"] });
    toast.success("Configuração da NFC-e salva");
  }

  async function cancelarNota(id: string) {
    const j = prompt("Justificativa do cancelamento (mínimo 15 caracteres):");
    if (!j) return;
    const r = await cancelar({ data: { notaId: id, justificativa: j } });
    r.ok ? toast.success(r.mensagem) : toast.error(r.mensagem);
    qc.invalidateQueries({ queryKey: ["nfce_notas"] });
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Emissão de NFC-e</CardTitle>
          <CardDescription>Módulo opcional. Quando ativado, aparece o botão "Emitir NFC-e" nas vendas finalizadas deste estabelecimento.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center gap-3">
            <Switch id="nfce-on" checked={habilitado} onCheckedChange={(v) => { setHabilitado(v); salvar({ nfce_habilitado: v }); }} />
            <Label htmlFor="nfce-on">{habilitado ? "NFC-e habilitada" : "NFC-e desabilitada"}</Label>
          </div>
          <div className="grid md:grid-cols-2 gap-4">
            <div>
              <Label>Ambiente</Label>
              <Select value={ambiente} onValueChange={setAmbiente}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="homologacao">Testes (sem valor fiscal)</SelectItem>
                  <SelectItem value="producao">Produção (valor fiscal)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Inscrição estadual</Label>
              <Input value={ie} onChange={(e) => setIe(e.target.value)} />
            </div>
          </div>
          <Button onClick={() => salvar({ nfce_ambiente: ambiente, inscricao_estadual: ie.trim() || null })}>Salvar</Button>
          <p className="text-xs text-muted-foreground">Cada produto precisa ter o NCM preenchido no cadastro de produtos. O CNPJ usado é o da aba Empresa.</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Notas emitidas</CardTitle></CardHeader>
        <CardContent className="divide-y">
          {notas.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma nota emitida.</p>}
          {notas.map((n: any) => (
            <div key={n.id} className="py-2 flex items-center gap-3 text-sm">
              <Badge variant={n.status === "autorizado" ? "default" : "secondary"}>{n.status}</Badge>
              <span>Nº {n.numero ?? "—"}</span>
              <span className="text-muted-foreground">{new Date(n.created_at).toLocaleString("pt-BR")}</span>
              <span className="text-muted-foreground truncate flex-1">{n.ambiente === "producao" ? "" : "(teste) "}{n.status !== "autorizado" ? n.mensagem : ""}</span>
              {n.url_danfe && <a className="underline" href={n.url_danfe} target="_blank" rel="noreferrer">Ver DANFE</a>}
              {n.status === "autorizado" && <Button size="sm" variant="destructive" onClick={() => cancelarNota(n.id)}>Cancelar</Button>}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
