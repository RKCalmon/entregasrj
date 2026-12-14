import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ShieldCheck } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { appMessage } from "@/components/AppMessage";
import { useDepositoAtual } from "@/hooks/useDepositoAtual";
import { autorizarOperacao, listCashApprovers } from "@/lib/cash-corrections.functions";
import { ROTULO_MOTIVO, rotuloTotalMenor, type MotivoAutorizacao, type ValoresAutorizados } from "@/lib/autorizacao.shared";

const fmt = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Referências mostradas ao gerente junto com os valores que ele autoriza (vêm da conferência do banco). */
export type ReferenciasAutorizacao = {
  limiteDesconto?: number;
  taxaCalculada?: number | null;
  fiado?: { saldo: number; limite: number; depois: number } | null;
  /** Venda reaberta: o total da última finalização (o novo total vai em valores.total_minimo). */
  totalOriginal?: number | null;
};

const TITULO_ACAO = { finalizar: "Finalizar a venda", cancelar: "Cancelar a venda", fechar: "Fechar o caixa" } as const;

/**
 * Pede o código do gerente para uma operação (passos 1 e 2 do CashCorrectionDialog): escolhe o
 * responsável da loja, confere a senha dele e devolve o código de uso único em onAutorizado.
 */
export function AutorizacaoGerenteDialog({ alvo, motivos, valores, referencias, onAutorizado, onClose }: {
  alvo: { kind: "venda" | "sessao"; id: string; action: "finalizar" | "cancelar" | "fechar" };
  motivos: MotivoAutorizacao[];
  /** Valores da tela que o código cobre (desconto e taxa de entrega da venda). */
  valores?: ValoresAutorizados;
  referencias?: ReferenciasAutorizacao;
  onAutorizado: (token: string) => void;
  onClose: () => void;
}) {
  const { depositoId } = useDepositoAtual();
  const listFn = useServerFn(listCashApprovers);
  const autorizarFn = useServerFn(autorizarOperacao);
  const [step, setStep] = useState<"responsavel" | "senha">("responsavel");
  const [responsavelId, setResponsavelId] = useState("");
  const [senha, setSenha] = useState("");
  const [busy, setBusy] = useState(false);
  const { data: approvers = [], isPending, isError } = useQuery({ queryKey: ["cash_approvers", depositoId], queryFn: () => listFn() });
  async function autorizar() {
    setBusy(true);
    try {
      const { token } = await autorizarFn({ data: { ...alvo, motivos, valores, responsavelId, senha } });
      setSenha("");
      onAutorizado(token);
    } catch (e) {
      setSenha("");
      appMessage.error(e instanceof Error ? e.message : "Não foi possível autorizar a operação.");
    } finally {
      setBusy(false);
    }
  }
  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}><DialogContent className="max-w-md">
    <DialogHeader>
      <DialogTitle className="flex items-center gap-2"><ShieldCheck className="h-5 w-5" />{step === "responsavel" ? "Autorização do gerente" : "Senha do responsável"}</DialogTitle>
      <DialogDescription>{TITULO_ACAO[alvo.action]} precisa de autorização do gerente.</DialogDescription>
    </DialogHeader>
    <ul className="list-disc pl-5 text-sm">{motivos.map((m) => <li key={m}>{rotuloDoMotivo(m, valores, referencias)}</li>)}</ul>
    {step === "responsavel" && <div className="space-y-3"><Label>Gerente, diretor ou Master</Label><Select value={responsavelId} onValueChange={setResponsavelId}><SelectTrigger><SelectValue placeholder="Selecione o responsável" /></SelectTrigger><SelectContent>{approvers.map((r) => <SelectItem key={r.id} value={r.id}>{r.nome}{r.cargo ? ` · ${r.cargo}` : ""}</SelectItem>)}</SelectContent></Select>{isPending && <p>Carregando responsáveis...</p>}{isError && <p className="text-destructive">Não foi possível consultar os responsáveis.</p>}{!isPending && !isError && approvers.length === 0 && <p className="text-muted-foreground">Nenhum responsável com acesso cadastrado neste estabelecimento.</p>}</div>}
    {step === "senha" && <form id="autorizacao-gerente" onSubmit={(e) => { e.preventDefault(); void autorizar(); }} className="space-y-3"><p className="font-semibold">{approvers.find((r) => r.id === responsavelId)?.nome}</p><Label htmlFor="autorizacao-gerente-senha">Senha do responsável</Label><Input id="autorizacao-gerente-senha" type="password" autoComplete="off" value={senha} onChange={(e) => setSenha(e.target.value)} autoFocus disabled={busy} /></form>}
    <DialogFooter><Button variant="outline" disabled={busy} onClick={onClose}>Cancelar</Button>{step === "responsavel" ? <Button disabled={!responsavelId || busy} onClick={() => setStep("senha")}>Continuar</Button> : <Button type="submit" form="autorizacao-gerente" disabled={!senha || busy}>{busy ? "Conferindo..." : "Conferir senha"}</Button>}</DialogFooter>
  </DialogContent></Dialog>;
}

/** O rótulo do motivo com o valor que o gerente autoriza e a referência (limite, taxa calculada ou total original). */
function rotuloDoMotivo(m: MotivoAutorizacao, valores?: ValoresAutorizados, ref?: ReferenciasAutorizacao): string {
  if (m === "total_menor_que_original" && valores?.total_minimo != null && ref?.totalOriginal != null) {
    return rotuloTotalMenor(ref.totalOriginal, valores.total_minimo);
  }
  return ROTULO_MOTIVO[m] + detalheDoMotivo(m, valores, ref);
}

/** O valor que o gerente autoriza em cada motivo, com a referência (limite ou taxa calculada). */
function detalheDoMotivo(m: MotivoAutorizacao, valores?: ValoresAutorizados, ref?: ReferenciasAutorizacao): string {
  if (m === "desconto_acima_limite" && valores?.desconto != null) {
    return `: desconto ${fmt(valores.desconto)}${ref?.limiteDesconto != null ? ` (limite ${fmt(ref.limiteDesconto)})` : ""}`;
  }
  if (m === "taxa_entrega_reduzida" && valores?.taxa_entrega != null) {
    return `: taxa de entrega ${fmt(valores.taxa_entrega)}${ref?.taxaCalculada != null ? ` (calculada ${fmt(ref.taxaCalculada)})` : ""}`;
  }
  if (m === "fiado_acima_limite" && ref?.fiado) {
    return `: o cliente fica devendo ${fmt(ref.fiado.depois)} (limite ${fmt(ref.fiado.limite)})`;
  }
  return "";
}
