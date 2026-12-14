import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ajustarEstoque, type MotivoAjusteEstoque } from "@/lib/venda-rpc";

const MOTIVOS: Array<{ valor: MotivoAjusteEstoque; rotulo: string }> = [
  { valor: "contagem", rotulo: "Contagem" },
  { valor: "perda", rotulo: "Perda" },
  { valor: "quebra", rotulo: "Quebra" },
  { valor: "outro", rotulo: "Outro" },
];

/**
 * "Ajustar estoque": pede a nova quantidade e o motivo. O banco (estoque_ajustar, 0063) grava a
 * diferença como movimento; o estoque nunca é escrito direto pela tela.
 */
export function AjustarEstoqueDialog({ produto, onClose, onSaved }: {
  produto: { id: string; descricao: string; estoque_atual: number; unidade: string };
  onClose: () => void;
  onSaved?: () => void;
}) {
  const qc = useQueryClient();
  const [quantidade, setQuantidade] = useState(String(Number(produto.estoque_atual)));
  const [motivo, setMotivo] = useState<MotivoAjusteEstoque>("contagem");
  const [observacao, setObservacao] = useState("");
  const [salvando, setSalvando] = useState(false);

  async function salvar() {
    const texto = quantidade.trim().replace(",", ".");
    const nova = Number(texto);
    if (texto === "" || !Number.isFinite(nova)) return toast.error("Informe a nova quantidade.");
    if (motivo === "outro" && !observacao.trim()) return toast.error("Descreva o motivo.");
    setSalvando(true);
    try {
      const delta = await ajustarEstoque({ produtoId: produto.id, novaQuantidade: nova, motivo, observacao });
      toast.success(delta === 0 ? "O estoque já estava nessa quantidade." : "Estoque ajustado");
      qc.invalidateQueries({ queryKey: ["produtos"] });
      qc.invalidateQueries({ queryKey: ["produtos_ativos"] });
      onSaved?.();
      onClose();
    } catch (e) {
      toast.error((e as Error).message || "Não foi possível ajustar o estoque.");
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Dialog open onOpenChange={(v) => !v && !salvando && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Ajustar estoque</DialogTitle>
          <DialogDescription>
            {produto.descricao} · estoque do sistema: {Number(produto.estoque_atual)} {produto.unidade}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-2">
            <Label htmlFor="ajuste-quantidade">Nova quantidade</Label>
            <Input id="ajuste-quantidade" type="text" inputMode="decimal" autoFocus value={quantidade}
              onFocus={(e) => e.target.select()}
              onChange={(e) => setQuantidade(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Motivo</Label>
            <Select value={motivo} onValueChange={(v) => setMotivo(v as MotivoAjusteEstoque)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {MOTIVOS.map((m) => <SelectItem key={m.valor} value={m.valor}>{m.rotulo}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="ajuste-observacao">
              Descrição{motivo === "outro" ? <span className="text-destructive"> *</span> : " (opcional)"}
            </Label>
            <Textarea id="ajuste-observacao" rows={2} value={observacao} onChange={(e) => setObservacao(e.target.value)}
              placeholder={motivo === "outro" ? "Descreva o motivo (obrigatório)" : ""} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={salvando}>Cancelar</Button>
          <Button onClick={salvar} disabled={salvando}>Salvar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
