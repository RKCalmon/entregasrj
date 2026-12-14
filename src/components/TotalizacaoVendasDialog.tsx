import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

const fmt = (n: number) =>
  n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

type Venda = any;

interface Props {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  vendasSessao: Venda[];
}

export function TotalizacaoVendasDialog({
  open,
  onClose,
  onConfirm,
  vendasSessao,
}: Props) {
  const totais = (() => {
    let dinheiro = 0;
    let pix = 0;
    let credito = 0;
    let debito = 0;
    let fiado = 0;
    let taxaServico = 0;

    for (const v of vendasSessao) {
      const taxa = Number(v.taxa_servico || 0);
      // vendas.total já inclui a taxa de serviço (0059).
      const totalVenda = Number(v.total || 0);
      const fp = (v.forma_pagamento || "").toString().toLowerCase();

      if (fp === "fiado") {
        fiado += totalVenda;
      } else {
        taxaServico += taxa;
        if (fp === "dinheiro") dinheiro += totalVenda;
        else if (fp === "pix") pix += totalVenda;
        else if (fp === "cartão de crédito" || fp === "cartao de credito" || fp === "credito" || fp === "crédito") credito += totalVenda;
        else if (fp === "cartão de débito" || fp === "cartao de debito" || fp === "debito" || fp === "débito") debito += totalVenda;
        else if (fp === "cartao" || fp === "cartão") {
          // fallback genérico — tentar inferir do label original
          const original = (v.forma_pagamento || "").toString().toLowerCase();
          if (original.includes("crédito") || original.includes("credito")) credito += totalVenda;
          else if (original.includes("débito") || original.includes("debito")) debito += totalVenda;
          else credito += totalVenda;
        }
      }
    }

    const totalVendas = dinheiro + pix + credito + debito + fiado;
    return { dinheiro, pix, credito, debito, fiado, taxaServico, totalVendas };
  })();

  const cards = [
    { label: "Dinheiro", value: totais.dinheiro, accent: "text-emerald-600" },
    { label: "PIX", value: totais.pix, accent: "text-cyan-600" },
    { label: "Crédito", value: totais.credito, accent: "text-blue-600" },
    { label: "Débito", value: totais.debito, accent: "text-indigo-600" },
    { label: "Fiado", value: totais.fiado, accent: "text-amber-600" },
    { label: "Serviço (10%)", value: totais.taxaServico, accent: "text-purple-600" },
  ];

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Totalização das vendas</DialogTitle>
        </DialogHeader>

        <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
          {cards.map((c) => (
            <Card key={c.label}>
              <CardContent className="p-4 text-center">
                <p className="text-xs text-muted-foreground mb-1">{c.label}</p>
                <p className={`text-lg font-semibold ${c.accent}`}>{fmt(c.value)}</p>
              </CardContent>
            </Card>
          ))}
        </div>

        <div className="border-t pt-4 mt-2 flex items-center justify-between">
          <span className="text-sm font-medium">TOTAL DE VENDAS</span>
          <span className="text-xl font-bold text-foreground">
            {fmt(totais.totalVendas)}
          </span>
        </div>

        <div className="flex justify-end pt-2">
          <Button onClick={() => { onConfirm(); onClose(); }} className="w-full md:w-auto">
            Ok
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
