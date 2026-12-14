import { useState } from "react";
import { Trash2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CurrencyInput } from "@/components/CurrencyInput";
import { FORMAS_PAGAMENTO as FORMAS, ROTULO_FORMA, adicionarForma, dividirEmPartes, resumoPagamentos, type FormaPagamento, type ParteDePagamento } from "@/lib/venda-totais.shared";

const fmt = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });


/**
 * Pagamento em uma ou mais partes. A primeira forma recebe o total; "+ outra forma" recebe o que
 * falta ou divide a última parte; "Dividir por N pessoas" preenche N partes iguais. As contas são
 * de venda-totais.shared (pré-visualização); quem confere e grava é o banco.
 */
export function PagamentoDividido({ total, partes, onChange, fiadoPermitido, disabled }: {
  total: number;
  partes: ParteDePagamento[];
  onChange: (p: ParteDePagamento[]) => void;
  fiadoPermitido: boolean;
  disabled: boolean;
}) {
  const [pessoas, setPessoas] = useState(2);
  const { pago, falta } = resumoPagamentos(partes, total);
  const formas = FORMAS.filter((f) => f !== "fiado" || fiadoPermitido);
  const sobra = Math.round((pago - total) * 100) / 100;

  function mudar(i: number, parte: Partial<ParteDePagamento>) {
    onChange(partes.map((p, j) => {
      if (j !== i) return p;
      const nova = { ...p, ...parte };
      if (nova.forma !== "dinheiro") delete nova.recebido;
      return nova;
    }));
  }

  function outraForma() {
    const usadas = new Set(partes.map((p) => p.forma));
    const forma = formas.find((f) => !usadas.has(f)) ?? "dinheiro";
    onChange(adicionarForma(partes, forma, total));
  }

  // Cada parte vale ao menos R$ 0,01: N não passa do total em centavos.
  const maxPessoas = Math.max(1, Math.min(50, Math.round(total * 100)));
  const n = Math.max(1, Math.min(maxPessoas, Math.floor(pessoas || 1)));

  function dividir() {
    const padrao = partes[0]?.forma ?? "dinheiro";
    onChange(dividirEmPartes(total, n).map((valor, i) => ({ forma: partes[i]?.forma ?? padrao, valor })));
  }

  return (
    <div className="space-y-2">
      <Label>Pagamento</Label>
      {partes.map((p, i) => {
        const troco = p.forma === "dinheiro" && p.recebido != null ? Math.max(0, Number(p.recebido) - Number(p.valor)) : 0;
        return (
          <div key={i} className="flex flex-wrap items-end gap-2">
            <div className="w-40">
              <Select value={p.forma} onValueChange={(v) => mudar(i, { forma: v as FormaPagamento })} disabled={disabled}>
                <SelectTrigger aria-label={`Forma da parte ${i + 1}`}><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(formas.includes(p.forma) ? formas : [...formas, p.forma]).map((f) => (
                    <SelectItem key={f} value={f}>{ROTULO_FORMA[f]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="w-32">
              <CurrencyInput aria-label={`Valor da parte ${i + 1}`} value={p.valor} onChange={(valor) => mudar(i, { valor })} disabled={disabled} />
            </div>
            {p.forma === "dinheiro" && (
              <>
                <div className="w-32">
                  <span className="text-xs text-muted-foreground">Recebido</span>
                  <CurrencyInput aria-label={`Recebido da parte ${i + 1}`} value={p.recebido ?? 0} onChange={(recebido) => mudar(i, { recebido: recebido > 0 ? recebido : null })} disabled={disabled} />
                </div>
                <div className="w-28">
                  <span className="text-xs text-muted-foreground">Troco</span>
                  <Input readOnly value={fmt(troco)} aria-label={`Troco da parte ${i + 1}`} />
                </div>
              </>
            )}
            {partes.length > 1 && (
              <Button type="button" size="icon" variant="ghost" onClick={() => onChange(partes.filter((_, j) => j !== i))} disabled={disabled} aria-label={`Tirar a parte ${i + 1}`}>
                <Trash2 className="h-3 w-3" />
              </Button>
            )}
          </div>
        );
      })}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="outline" onClick={outraForma} disabled={disabled}>
          + outra forma
        </Button>
        <Input
          type="number"
          min={1}
          max={maxPessoas}
          className="w-16 h-8"
          aria-label="Número de pessoas"
          value={pessoas}
          onChange={(e) => setPessoas(Number(e.target.value))}
          disabled={disabled}
        />
        <Button type="button" size="sm" variant="outline" onClick={dividir} disabled={disabled || total <= 0}>
          <Users className="h-3 w-3 mr-1" />Dividir por {n} {n === 1 ? "pessoa" : "pessoas"}
        </Button>
        {falta > 0 && <span className="text-sm font-semibold text-destructive">Falta {fmt(falta)}</span>}
        {sobra > 0 && <span className="text-sm font-semibold text-destructive">Passou {fmt(sobra)} do total</span>}
      </div>
    </div>
  );
}
