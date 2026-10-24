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
import { printThermalHtml, thermalReceiptStyles, money } from "@/lib/thermalPrint";
import { useRef, useState } from "react";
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
  const receiptRef = useRef<HTMLDivElement>(null);
  const [askSegundaVia, setAskSegundaVia] = useState(false);
  const [emitindo, setEmitindo] = useState(false);
  const nfceOn = !!(empresa as any)?.nfce_habilitado;

  const { data: venda } = useQuery({
    queryKey: ["recibo", vendaId],
    enabled: !!vendaId,
    queryFn: async () => {
      if (!vendaId) return null;
      const { data } = await supabase
        .from("vendas")
        .select("*, cliente:clientes(nome, cpf, telefone), itens:venda_itens(*, produto:produtos(descricao, codigo)), entrega:entregas(*, entregador:funcionarios(nome))")
        .eq("id", vendaId)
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

  function imprimir() {
    if (!v) return;
    const content = receiptRef.current?.outerHTML;
    if (!content) return;
    const titulo = `Cupom ${v.numero}`;
    if (isEntrega) {
      printThermalHtml(content, titulo);
      setAskSegundaVia(true);
      return;
    }
    if (recemFinalizada) {
      // Fecha primeiro e só imprime depois que a tela da nova venda foi desenhada:
      // a janela de impressão congela a página e prenderia o cupom na tela.
      flushSync(() => onClose());
      requestAnimationFrame(() =>
        requestAnimationFrame(() => setTimeout(() => printThermalHtml(content, titulo), 50)),
      );
      return;
    }
    printThermalHtml(content, titulo);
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
      const content = receiptRef.current?.outerHTML;
      if (content) printThermalHtml(content, `Cupom ${v.numero} - Via Entregador`);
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
          <style>{thermalReceiptStyles}</style>
          <div className="overflow-y-auto p-2">
          <div ref={receiptRef} className="thermal-receipt" id="recibo-print">
            <div className="receipt-center">
              {empresa?.logo_url && <img src={empresa.logo_url} className="receipt-logo" alt="Logomarca do depósito" />}
              <p className="receipt-heading">{empresa?.nome_fantasia || empresa?.razao_social || "Empresa"}</p>
              {empresa?.cnpj && <p className="receipt-detail">CNPJ {empresa.cnpj}</p>}
              <p className="receipt-detail">{enderecoLinha(empresa as any)}</p>
              {empresa?.telefone && <p className="receipt-detail">Tel: {empresa.telefone}</p>}
            </div>
            <div className="receipt-section receipt-center">
              <p className="receipt-heading">CUPOM NÃO FISCAL</p>
              <p>Venda nº {(venda as any)?.numero} · {(venda as any)?.tipo}</p>
              {(venda as any)?.finalizada_em && (
                <p>{format(new Date((venda as any).finalizada_em), "dd/MM/yyyy HH:mm", { locale: ptBR })}</p>
              )}
              {(venda as any)?.cliente?.nome && <p>Cliente: {(venda as any).cliente.nome}</p>}
            </div>
            <div className="receipt-section">
              <table className="w-full">
                <thead>
                  <tr ><th className="text-left">Item</th><th className="text-right">Qtd</th><th className="text-right">Unitário</th><th className="text-right">Total</th></tr>
                </thead>
                <tbody>
                  {((venda as any)?.itens ?? []).map((i: any) => (
                    <tr key={i.id}>
                      <td>{i.produto?.descricao}</td>
                      <td className="text-right">{Number(i.quantidade)}</td>
                      <td className="text-right">{fmt(Number(i.preco_unitario))}</td>
                      <td className="text-right">{fmt(Number(i.quantidade) * Number(i.preco_unitario))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="receipt-section">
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
              <div className="receipt-section">
                <p className="font-bold text-center">INFORMAÇÕES DA ENTREGA</p>
                <p>Cliente: {v?.cliente?.nome || entrega.destinatario}</p>
                {enderecoEntrega && <p>Endereço: {enderecoEntrega}</p>}
                {(entrega.telefone || v?.cliente?.telefone) && <p>Telefone: {entrega.telefone || v?.cliente?.telefone}</p>}
                {entrega.referencia && <p>Ponto de Referência: {entrega.referencia}</p>}
                <p>Entrega realizada por {entrega.entregador?.nome || "—"}.</p>
              </div>
            )}
            <div className="receipt-footer">
              <p>*** Obrigado pela preferência ***</p>
              <div className="footer-gap" />
              <div className="footer-dotted" />
              <div className="footer-gap" />
              <p className="receipt-footer-brand">Sistema desenvolvido por POWER SYS</p>
              <p className="receipt-footer-phone">WhatsApp 21 98887-5050</p>
            </div>
          </div>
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

function Row({ k, v }: { k: string; v: string; bold?: boolean }) {
  return <div className="receipt-row"><span>{k}</span><span>{v}</span></div>;
}
