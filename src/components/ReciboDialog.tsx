import { Dialog, DialogContent } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEmpresa, enderecoLinha } from "@/hooks/useEmpresa";
import { Printer, FileText } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { emitirNfce } from "@/lib/nfce.functions";
import { appMessage } from "@/components/AppMessage";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { printThermal, row, center, sep, money } from "@/lib/thermalPrint";
import { useState } from "react";
import { flushSync } from "react-dom";


interface Props {
  vendaId: string | null;
  onClose: () => void;
  taxaServico?: boolean;
  /** true quando o cupom acabou de ser gerado por uma venda finalizada: imprimir ou emitir NFC-e já leva para uma nova venda. */
  recemFinalizada?: boolean;
}

const fmt = (n: number) => money(n);

export function ReciboDialog({ vendaId, onClose, taxaServico: taxaServicoProp = false, recemFinalizada = false }: Props) {
  const { data: empresa } = useEmpresa();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const emitirNfceFn = useServerFn(emitirNfce);
  const [askSegundaVia, setAskSegundaVia] = useState(false);
  const [emitindo, setEmitindo] = useState(false);
  const nfceOn = !!(empresa as any)?.nfce_habilitado;

  const { data: venda } = useQuery({
    queryKey: ["recibo", vendaId],
    enabled: !!vendaId,
    queryFn: async () => {
      const { data } = await supabase
        .from("vendas")
        .select("*, cliente:clientes(nome, cpf, telefone), itens:venda_itens(*, produto:produtos(descricao, codigo)), entrega:entregas(*, entregador:funcionarios(nome))")
        .eq("id", vendaId!)
        .maybeSingle();
      return data;
    },
  });

  const v: any = venda;
  const taxaServicoStored = Number(v?.taxa_servico ?? 0) > 0;
  const taxaServico = taxaServicoProp || taxaServicoStored;
  const taxaServicoValor = taxaServicoStored ? Number(v.taxa_servico) : Number(v?.total ?? 0) * 0.1;
  const entrega = Array.isArray(v?.entrega) ? v?.entrega?.[0] : v?.entrega;
  const isEntrega = v?.tipo === "entrega" && entrega;
  const enderecoEntrega = entrega
    ? [entrega.logradouro, entrega.numero, entrega.complemento, entrega.bairro, entrega.cidade, entrega.uf].filter(Boolean).join(", ")
    : "";

  function buildLines(): string[] {
    const lines: string[] = [];
    const nome = empresa?.nome_fantasia || empresa?.razao_social || "Empresa";
    lines.push(center(nome.toUpperCase()));
    if (empresa?.cnpj) lines.push(center(`CNPJ ${empresa.cnpj}`));
    const end = enderecoLinha(empresa as any);
    if (end) lines.push(center(end));
    if (empresa?.telefone) lines.push(center(`Tel: ${empresa.telefone}`));
    lines.push(sep("="));
    lines.push(center("CUPOM NAO FISCAL"));
    lines.push(center(`Venda nº ${v.numero} - ${String(v.tipo).toUpperCase()}`));
    if (v.finalizada_em) lines.push(center(format(new Date(v.finalizada_em), "dd/MM/yyyy HH:mm", { locale: ptBR })));
    if (v.cliente?.nome) lines.push(row("Cliente:", v.cliente.nome));
    lines.push(sep("-"));
    lines.push(row("ITEM", "QTD x UNIT          TOTAL"));
    lines.push(sep("-"));
    for (const i of (v.itens ?? []) as any[]) {
      const desc = (i.produto?.descricao ?? "").toString();
      const qtd = Number(i.quantidade);
      const unit = Number(i.preco_unitario);
      const tot = qtd * unit;
      const right = `${qtd}x ${money(unit)}   ${money(tot)}`;
      if (desc.length + right.length + 1 > 80) {
        lines.push(desc);
        lines.push(row("", right));
      } else {
        lines.push(row(desc, right));
      }
    }
    lines.push(sep("-"));
    lines.push(row("Subtotal:", money(Number(v.subtotal ?? 0))));
    if (Number(v.desconto ?? 0) > 0) lines.push(row("Desconto:", "-" + money(Number(v.desconto))));
    if (Number(v.taxa_entrega ?? 0) > 0) lines.push(row("Taxa entrega:", money(Number(v.taxa_entrega))));
    lines.push(row("TOTAL:", money(Number(v.total ?? 0))));
    if (taxaServico) {
      const tx = taxaServicoValor;
      lines.push(row("Taxa de serviço - 10%:", money(tx)));
      lines.push(row("Total + Taxa de serviço:", money(Number(v.total ?? 0) + tx)));
    }
    lines.push(row("Pagamento:", String(v.forma_pagamento ?? "").toUpperCase()));
    if (String(v.forma_pagamento) === "dinheiro" && Number(v.valor_recebido ?? 0) > 0) {
      const recebido = Number(v.valor_recebido);
      const troco = Math.max(0, recebido - Number(v.total ?? 0));
      lines.push(row("Valor recebido:", money(recebido)));
      lines.push(row("Troco:", money(troco)));
    }
    if (isEntrega) {
      lines.push("");
      lines.push(sep("="));
      lines.push(center("INFORMACOES DA ENTREGA"));
      lines.push(sep("="));
      lines.push(row("Cliente:", v?.cliente?.nome || entrega.destinatario || "—"));
      if (enderecoEntrega) lines.push(row("Endereço:", enderecoEntrega));
      const tel = entrega.telefone || v?.cliente?.telefone;
      if (tel) lines.push(row("Telefone:", tel));
      if (entrega.referencia) lines.push(row("Ponto de Referência:", entrega.referencia));
      lines.push("");
      lines.push(`Entrega realizada por ${entrega.entregador?.nome || "—"}.`);
    }
    lines.push("");
    lines.push(center("*** Obrigado pela preferência ***"));
    return lines;
  }

  function imprimir() {
    if (!v) return;
    const lines = buildLines();
    const titulo = `Cupom ${v.numero}`;
    if (isEntrega) {
      printThermal(lines, titulo);
      setAskSegundaVia(true);
      return;
    }
    if (recemFinalizada) {
      // Fecha primeiro e só imprime depois que a tela da nova venda foi desenhada:
      // a janela de impressão congela a página e prenderia o cupom na tela.
      flushSync(() => onClose());
      requestAnimationFrame(() =>
        requestAnimationFrame(() => setTimeout(() => printThermal(lines, titulo), 50)),
      );
      return;
    }
    printThermal(lines, titulo);
  }

  async function emitirNota() {
    if (!vendaId) return;
    setEmitindo(true);
    try {
      const r = await emitirNfceFn({ data: { vendaId } });
      if (r.ok) {
        appMessage.success(r.mensagem, "NFC-e");
        const url = (r as any).nota?.url_danfe;
        if (url) window.open(url, "_blank");
      } else {
        appMessage.error(r.mensagem, "A NFC-e não foi emitida");
      }
      qc.invalidateQueries({ queryKey: ["nfce_notas"] });
    } catch (e: any) {
      appMessage.error(e?.message ?? "Erro ao emitir a NFC-e.", "A NFC-e não foi emitida");
    } finally {
      setEmitindo(false);
      if (recemFinalizada) onClose();
    }
  }

  function finalizarFluxoEntrega(comSegundaVia: boolean) {
    setAskSegundaVia(false);
    if (comSegundaVia) {
      printThermal(buildLines(), `Cupom ${v.numero} - Via Entregador`);
    }
    onClose();
    navigate({ to: "/pdv", search: { nova: true } });
  }


  return (
    <>
      {/* Montado só enquanto há venda: ao fechar some na hora, sem animação de saída
          que a janela de impressão pode congelar. */}
      {vendaId && (
      <Dialog open onOpenChange={(v) => !v && onClose()}>
        <DialogContent className="max-w-sm p-0 max-h-[95vh] flex flex-col gap-0">
          <div className="p-2 bg-white text-black font-mono text-[11px] leading-tight overflow-y-auto" id="recibo-print">
            <div className="text-center mb-1">
              {empresa?.logo_url && <img src={empresa.logo_url} className="h-10 mx-auto mb-0.5 object-contain" alt="logo" />}
              <p className="font-bold text-xs">{empresa?.nome_fantasia || empresa?.razao_social || "Empresa"}</p>
              {empresa?.cnpj && <p>CNPJ {empresa.cnpj}</p>}
              <p>{enderecoLinha(empresa as any)}</p>
              {empresa?.telefone && <p>Tel: {empresa.telefone}</p>}
            </div>
            <div className="border-t border-dashed border-black pt-1 mb-1 text-center">
              <p className="font-bold">CUPOM NÃO FISCAL</p>
              <p>Venda nº {(venda as any)?.numero} · {(venda as any)?.tipo}</p>
              {(venda as any)?.finalizada_em && (
                <p>{format(new Date((venda as any).finalizada_em), "dd/MM/yyyy HH:mm", { locale: ptBR })}</p>
              )}
              {(venda as any)?.cliente?.nome && <p>Cliente: {(venda as any).cliente.nome}</p>}
            </div>
            <div className="border-t border-dashed border-black pt-1">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-dashed border-black"><th className="text-left">Item</th><th className="text-right">Qtd</th><th className="text-right">Total</th></tr>
                </thead>
                <tbody>
                  {((venda as any)?.itens ?? []).map((i: any) => (
                    <tr key={i.id}>
                      <td>{i.produto?.descricao}</td>
                      <td className="text-right whitespace-nowrap">{Number(i.quantidade)}x{fmt(Number(i.preco_unitario))}</td>
                      <td className="text-right whitespace-nowrap">{fmt(Number(i.quantidade) * Number(i.preco_unitario))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="border-t border-dashed border-black pt-1 mt-1">
              <Row k="Subtotal" v={fmt(Number((venda as any)?.subtotal ?? 0))} />
              {Number((venda as any)?.desconto ?? 0) > 0 && <Row k="Desconto" v={"-" + fmt(Number((venda as any).desconto))} />}
              {Number((venda as any)?.taxa_entrega ?? 0) > 0 && <Row k="Taxa entrega" v={fmt(Number((venda as any).taxa_entrega))} />}
              <Row k="TOTAL" v={fmt(Number((venda as any)?.total ?? 0))} bold />
              {taxaServico && (
                <>
                  <Row k="Taxa de serviço - 10%" v={fmt(taxaServicoValor)} />
                  <Row k="Total + Taxa de serviço" v={fmt(Number((venda as any)?.total ?? 0) + taxaServicoValor)} bold />
                </>
              )}
              <Row k="Pagamento" v={String((venda as any)?.forma_pagamento ?? "").toUpperCase()} />
              {String((venda as any)?.forma_pagamento) === "dinheiro" && Number((venda as any)?.valor_recebido ?? 0) > 0 && (
                <>
                  <Row k="Valor recebido" v={fmt(Number((venda as any).valor_recebido))} />
                  <Row k="Troco" v={fmt(Math.max(0, Number((venda as any).valor_recebido) - Number((venda as any).total ?? 0)))} />
                </>
              )}
            </div>
            {isEntrega && (
              <div className="border-t border-dashed border-black pt-1 mt-1">
                <p className="font-bold text-center">INFORMAÇÕES DA ENTREGA</p>
                <p>Cliente: {v?.cliente?.nome || entrega.destinatario}</p>
                {enderecoEntrega && <p>Endereço: {enderecoEntrega}</p>}
                {(entrega.telefone || v?.cliente?.telefone) && <p>Telefone: {entrega.telefone || v?.cliente?.telefone}</p>}
                {entrega.referencia && <p>Ponto de Referência: {entrega.referencia}</p>}
                <p>Entrega realizada por {entrega.entregador?.nome || "—"}.</p>
              </div>
            )}
            <p className="text-center mt-1">*** Obrigado pela preferência ***</p>
          </div>
          <div className="p-2 border-t flex gap-2 shrink-0">
            <Button variant="outline" onClick={onClose} className="flex-1" size="sm">Fechar</Button>
            <Button onClick={imprimir} className="flex-1" size="sm"><Printer className="h-4 w-4 mr-2" />Imprimir</Button>
            {nfceOn && v?.status === "finalizada" && (
              <Button variant="secondary" onClick={emitirNota} disabled={emitindo} size="sm" className="flex-1 whitespace-nowrap">
                <FileText className="h-4 w-4 mr-2" />{emitindo ? "Emitindo..." : "Emitir NFC-e"}
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
      )}

      <AlertDialog open={askSegundaVia} onOpenChange={(o) => !o && setAskSegundaVia(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Segunda via do comprovante</AlertDialogTitle>
            <AlertDialogDescription>
              Deseja imprimir uma via do comprovante para o entregador?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => finalizarFluxoEntrega(false)}>Não</AlertDialogCancel>
            <AlertDialogAction onClick={() => finalizarFluxoEntrega(true)}>Sim</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function Row({ k, v, bold }: { k: string; v: string; bold?: boolean }) {
  return <div className={`flex justify-between ${bold ? "font-bold text-sm" : ""}`}><span>{k}</span><span>{v}</span></div>;
}
