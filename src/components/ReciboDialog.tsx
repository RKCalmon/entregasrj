import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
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
import { useEmpresa } from "@/hooks/useEmpresa";
import { ThermalHeader, ThermalFooter } from "@/components/ThermalIdentity";
import { Printer, FileText, MessageCircle, Download, Share2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createReceiptPdf, downloadReceiptPdf } from "@/lib/receiptPdf";
import { receiptWhatsAppNumber, receiptWhatsAppUrl, RECEIPT_WHATSAPP_MESSAGE } from "@/lib/receipt-whatsapp.shared";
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
  const [whatsappOpen, setWhatsappOpen] = useState(false);
  const [whatsapp, setWhatsapp] = useState("");
  const [pdf, setPdf] = useState<File | null>(null);
  const [gerandoPdf, setGerandoPdf] = useState(false);
  const [compartilhando, setCompartilhando] = useState(false);
  const [whatsappError, setWhatsappError] = useState("");
  const nfceOn = !!(empresa as any)?.nfce_habilitado;

  const { data: venda } = useQuery({
    queryKey: ["recibo", vendaId],
    enabled: !!vendaId,
    queryFn: async () => {
      if (!vendaId) return null;
      const { data, error } = await supabase
        .from("vendas")
        .select("*, cliente:clientes(nome, cpf, telefone, whatsapp), itens:venda_itens(*, produto:produtos(descricao, codigo)), entrega:entregas(*, entregador:funcionarios(nome))")
        .eq("id", vendaId)
        .maybeSingle();
      if (error) throw error;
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

  function concluirWhatsApp() {
    setWhatsappOpen(false);
    setPdf(null);
    if (recemFinalizada) onClose();
  }

  async function prepararWhatsApp() {
    const content = receiptRef.current?.outerHTML;
    if (!v || !content || !empresa) return;
    const number = receiptWhatsAppNumber(v.cliente?.whatsapp);
    // Reserve the conversation in the click gesture so popup blockers do not reject it.
    const conversation = number ? window.open("about:blank", "_blank") : null;
    if (conversation) conversation.opener = null;
    setWhatsapp(number ?? "");
    setPdf(null);
    setWhatsappError("");
    setWhatsappOpen(true);
    setGerandoPdf(true);
    try {
      const file = await createReceiptPdf(content, String(v.numero));
      setPdf(file);
      if (number) {
        downloadReceiptPdf(file);
        if (conversation) conversation.location.href = receiptWhatsAppUrl(number);
        else setWhatsappError("A conversa foi bloqueada pelo navegador. Toque em Abrir WhatsApp.");
      }
    } catch {
      conversation?.close();
      setWhatsappError("Não foi possível gerar o PDF completo do cupom. Feche esta janela e tente novamente.");
    } finally {
      setGerandoPdf(false);
    }
  }

  function abrirWhatsApp() {
    const number = receiptWhatsAppNumber(whatsapp);
    if (!number) return setWhatsappError("Informe um WhatsApp válido com DDD.");
    if (!pdf) return;
    downloadReceiptPdf(pdf);
    window.open(receiptWhatsAppUrl(number), "_blank", "noopener,noreferrer");
    setWhatsappError("");
  }

  async function compartilharPdf() {
    if (!pdf) return;
    if (!navigator.canShare?.({ files: [pdf] })) {
      abrirWhatsApp();
      return;
    }
    setCompartilhando(true);
    try {
      await navigator.share({ files: [pdf], text: RECEIPT_WHATSAPP_MESSAGE });
      concluirWhatsApp();
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) {
        setWhatsappError("Não foi possível compartilhar. Use Abrir WhatsApp e anexe o PDF baixado.");
      }
    } finally {
      setCompartilhando(false);
    }
  }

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
            <ThermalHeader empresa={empresa} />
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
            <ThermalFooter />
          </div>
          </div>
          <div className="p-2 border-t flex flex-wrap gap-2 shrink-0">
            <Button variant="outline" onClick={onClose} className="flex-1" size="sm">Fechar</Button>
            <Button onClick={imprimir} className="flex-1" size="sm"><Printer className="h-4 w-4 mr-2" />Imprimir</Button>
            <Button variant="secondary" onClick={prepararWhatsApp} disabled={!v || !empresa || gerandoPdf} className="flex-1" size="sm"><MessageCircle className="h-4 w-4 mr-2" />WhatsApp</Button>
            {nfceOn && v?.status === "finalizada" && (
              <Button variant="secondary" onClick={emitirNota} disabled={emitindo} size="sm" className="flex-1 whitespace-nowrap">
                <FileText className="h-4 w-4 mr-2" />{emitindo ? "Emitindo..." : "Emitir NFC-e"}
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
      )}

      {whatsappOpen && (
        <Dialog open onOpenChange={(open) => !open && !gerandoPdf && !compartilhando && concluirWhatsApp()}>
          <DialogContent className="max-w-sm" onEscapeKeyDown={(event) => (gerandoPdf || compartilhando) && event.preventDefault()} onInteractOutside={(event) => event.preventDefault()}>
            <DialogHeader>
              <DialogTitle>Cupom pelo WhatsApp</DialogTitle>
              <DialogDescription>O WhatsApp não aceita anexos automáticos por link. Anexe o PDF baixado na conversa ou compartilhe o arquivo e escolha o contato no WhatsApp.</DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <Label htmlFor="cupom-whatsapp">WhatsApp do cliente (com DDD)</Label>
              <Input id="cupom-whatsapp" type="tel" inputMode="tel" autoComplete="tel" value={whatsapp} onChange={(event) => { setWhatsapp(event.target.value); setWhatsappError(""); }} placeholder="(21) 99999-9999" disabled={gerandoPdf || compartilhando} />
              {gerandoPdf && <p role="status" className="text-sm text-muted-foreground">Gerando PDF do cupom...</p>}
              {whatsappError && <p role="alert" className="text-sm text-destructive">{whatsappError}</p>}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button onClick={abrirWhatsApp} disabled={!pdf || compartilhando} className="flex-1"><MessageCircle className="h-4 w-4 mr-2" />Abrir WhatsApp</Button>
              <Button variant="outline" onClick={compartilharPdf} disabled={!pdf || compartilhando} className="flex-1"><Share2 className="h-4 w-4 mr-2" />Compartilhar PDF</Button>
              <Button variant="outline" onClick={() => pdf && downloadReceiptPdf(pdf)} disabled={!pdf || compartilhando} className="flex-1"><Download className="h-4 w-4 mr-2" />Baixar PDF</Button>
              <Button variant="secondary" onClick={concluirWhatsApp} disabled={gerandoPdf || compartilhando} className="flex-1">Concluir</Button>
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
