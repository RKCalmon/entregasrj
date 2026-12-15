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
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { AutorizacaoGerenteDialog } from "@/components/AutorizacaoGerenteDialog";
import { useAuth } from "@/hooks/useAuth";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEmpresa } from "@/hooks/useEmpresa";
import { ThermalHeader, ThermalFooter } from "@/components/ThermalIdentity";
import { Printer, FileText, MessageCircle, Download, ArrowLeft, Ban } from "lucide-react";
import { createReceiptPdf, downloadReceiptPdf } from "@/lib/receiptPdf";
import { RECEIPT_WHATSAPP_MESSAGE, compartilharPeloAparelho, nomeArquivoCupom } from "@/lib/receipt-whatsapp.shared";
import { whatsAppMensagemUrl } from "@/lib/tracking.shared";
import { useServerFn } from "@tanstack/react-start";
import { emitirNfce } from "@/lib/nfce.functions";
import { appMessage } from "@/components/AppMessage";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { ordenarItensDaVenda } from "@/lib/venda-totais.shared";
import { cupomItensHtml, printThermalHtml, thermalReceiptStyles, money } from "@/lib/thermalPrint";
import { reabrirVendaDireto } from "@/lib/cash-corrections.functions";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { buscarEquipeResumoParaNomes } from "@/lib/equipe-resumo";
import { buscarPagamentosDaVenda, cancelarVenda } from "@/lib/venda-rpc";
import { partesDoRecibo, reciboCancelado } from "@/lib/recibo-pagamentos";
import { ROTULO_FORMA } from "@/lib/venda-totais.shared";


interface Props {
  vendaId: string | null;
  onClose: () => void;
  /** true quando o cupom acabou de ser gerado por uma venda finalizada: imprimir ou emitir NFC-e já leva para uma nova venda. */
  recemFinalizada?: boolean;
  /** Passado quando a venda pode voltar para a tela de venda: o botão "Voltar" reabre a venda direto. */
  onVoltar?: () => void;
  /** Envio do status "Pedido recebido": já abre o PDF do recibo para compartilhar com esta mensagem. */
  whatsapp?: { texto: string; telefone?: string | null };
}

const fmt = (n: number) => money(n);

export function ReciboDialog({ vendaId, onClose, recemFinalizada = false, onVoltar, whatsapp }: Props) {
  const { data: empresa } = useEmpresa();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const emitirNfceFn = useServerFn(emitirNfce);
  const reabrirFn = useServerFn(reabrirVendaDireto);
  const receiptRef = useRef<HTMLDivElement>(null);
  const [askSegundaVia, setAskSegundaVia] = useState(false);
  const [emitindo, setEmitindo] = useState(false);
  const [confirmarNfce, setConfirmarNfce] = useState(false);
  const [whatsappOpen, setWhatsappOpen] = useState(false);
  const [pdf, setPdf] = useState<File | null>(null);
  const [gerandoPdf, setGerandoPdf] = useState(false);
  const [compartilhando, setCompartilhando] = useState(false);
  const [whatsappError, setWhatsappError] = useState("");
  const [pdfBaixado, setPdfBaixado] = useState(false);
  const [reabrindo, setReabrindo] = useState(false);
  const { isAdminOrManager } = useAuth();
  // Cancelar a venda finalizada: pede o motivo; quem não é gerente pede também o código dele.
  const [cancelando, setCancelando] = useState<"motivo" | "autorizacao" | null>(null);
  const [motivoCancelamento, setMotivoCancelamento] = useState("");
  const [gravandoCancelamento, setGravandoCancelamento] = useState(false);
  const nfceOn = !!(empresa as any)?.nfce_habilitado;

  const { data: venda } = useQuery({
    queryKey: ["recibo", vendaId],
    enabled: !!vendaId,
    queryFn: async () => {
      if (!vendaId) return null;
      const { data, error } = await supabase
        .from("vendas")
        .select("*, cliente:clientes(nome, cpf, telefone, whatsapp), itens:venda_itens(*, produto:produtos(descricao, codigo)), entrega:entregas(*)")
        .eq("id", vendaId)
        .maybeSingle();
      if (error) throw error;
      // Uma linha por parte do pagamento: da finalizada, as ativas; da cancelada, as estornadas
      // pelo cancelamento (o cupom mostra o que foi devolvido, com a marca de cancelada).
      const pagamentos = data && (data.status === "finalizada" || data.status === "cancelada")
        ? partesDoRecibo(data, await buscarPagamentosDaVenda(vendaId, { incluirEstornadas: data.status === "cancelada" }))
        : [];
      if (data) Object.assign(data, { pagamentos });
      // A equipe não lê funcionarios (0051): o nome do entregador vem de equipe_resumo.
      const entregas = (Array.isArray(data?.entrega) ? data.entrega : data?.entrega ? [data.entrega] : []) as Array<{ entregador_id: string | null }>;
      if (!data || !entregas.some((e) => e.entregador_id)) return data;
      const equipe = await buscarEquipeResumoParaNomes();
      const nome = (id: string | null) => equipe.find((f) => f.id === id)?.nome ?? null;
      const comNome = entregas.map((e) => ({ ...e, entregador: e.entregador_id ? { nome: nome(e.entregador_id) } : null }));
      return { ...data, entrega: Array.isArray(data.entrega) ? comNome : comNome[0] };
    },
  });

  const v: any = venda;
  // vendas.total já inclui a taxa de serviço (0059).
  const taxaServicoValor = Number(v?.taxa_servico ?? 0);
  const pagamentos: Array<{ id: string; forma: keyof typeof ROTULO_FORMA; valor: number; valor_recebido: number | null }> = v?.pagamentos ?? [];
  const cancelada = reciboCancelado(v);
  const entrega = Array.isArray(v?.entrega) ? v?.entrega?.[0] : v?.entrega;
  const isEntrega = v?.tipo === "entrega" && entrega;
  const enderecoEntrega = entrega
    ? [entrega.logradouro, entrega.numero, entrega.complemento, entrega.bairro, entrega.cidade, entrega.uf].filter(Boolean).join(", ")
    : "";

  function concluirWhatsApp() {
    setWhatsappOpen(false);
    setPdf(null);
    setPdfBaixado(false);
    if (recemFinalizada || whatsapp) onClose();
  }

  // "Voltar" reabre a venda direto, sem pedir responsável ou senha: o banco reverte
  // estoque, caixa e fiado em uma única transação e registra a auditoria.
  async function voltar() {
    if (!vendaId) return;
    setReabrindo(true);
    try {
      await reabrirFn({ data: { vendaId } });
      appMessage.success("A venda voltou para a tela de venda para incluir, excluir ou alterar itens. Estoque, caixa e fiado foram atualizados.");
      onVoltar?.();
    } catch (e: any) {
      appMessage.error(e?.message ?? "Não foi possível voltar para a venda.");
    } finally {
      setReabrindo(false);
    }
  }

  function confirmarMotivoCancelamento() {
    if (motivoCancelamento.trim().length < 3) return appMessage.error("Informe o motivo do cancelamento.");
    if (isAdminOrManager) void gravarCancelamento(null);
    else setCancelando("autorizacao");
  }

  // Uma transação no banco estorna caixa, fiado, pagamentos e estoque (cancelar_venda, 0062).
  async function gravarCancelamento(token: string | null) {
    if (!vendaId) return;
    setGravandoCancelamento(true);
    try {
      await cancelarVenda(vendaId, { motivo: motivoCancelamento.trim(), autorizacao: token });
      setCancelando(null);
      setMotivoCancelamento("");
      appMessage.success("Venda cancelada. Caixa, fiado e estoque foram estornados.");
      qc.invalidateQueries({ queryKey: ["recibo", vendaId] });
      qc.invalidateQueries({ queryKey: ["vendas"] });
      qc.invalidateQueries({ queryKey: ["caixa_movimentos"] });
      qc.invalidateQueries({ queryKey: ["produtos_ativos"] });
      onClose();
    } catch (e) {
      setCancelando("motivo");
      appMessage.error(e instanceof Error ? e.message : "Não foi possível cancelar a venda.");
    } finally {
      setGravandoCancelamento(false);
    }
  }

  // "Pedido recebido" pela aba Entregas: assim que o recibo aparece, já gera o PDF para compartilhar.
  const whatsappIniciado = useRef(false);
  useEffect(() => {
    if (!whatsapp || whatsappIniciado.current || !v || !empresa) return;
    const quadro = requestAnimationFrame(() => {
      if (whatsappIniciado.current || !receiptRef.current) return;
      whatsappIniciado.current = true;
      void prepararWhatsApp();
    });
    return () => cancelAnimationFrame(quadro);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [whatsapp, v, empresa]);

  async function prepararWhatsApp() {
    const content = receiptRef.current?.outerHTML;
    if (!v || !content || !empresa) return;
    setPdf(null);
    setWhatsappError("");
    setWhatsappOpen(true);
    setGerandoPdf(true);
    try {
      const file = await createReceiptPdf(content, nomeArquivoCupom({ numero: v.numero, cliente: v.cliente?.nome ?? entrega?.destinatario }));
      setPdf(file);
    } catch {
      setWhatsappError("Não foi possível gerar o PDF completo do cupom. Feche esta janela e tente novamente.");
    } finally {
      setGerandoPdf(false);
    }
  }

  // Celular: menu de compartilhar do aparelho. Computador: baixa o PDF e abre a conversa (WhatsApp Web).
  const peloAparelho = typeof navigator !== "undefined" && compartilharPeloAparelho(navigator as never);
  const textoWhatsApp = whatsapp?.texto ?? RECEIPT_WHATSAPP_MESSAGE;
  const telefoneWhatsApp = whatsapp ? whatsapp.telefone : (v?.cliente?.whatsapp ?? v?.cliente?.telefone ?? entrega?.telefone ?? null);

  // Abre a conversa no próprio clique (depois de um await o navegador bloquearia a nova aba).
  function baixarEAbrirConversa() {
    if (!pdf) return;
    window.open(whatsAppMensagemUrl(textoWhatsApp, telefoneWhatsApp), "_blank", "noopener,noreferrer");
    downloadReceiptPdf(pdf);
    setWhatsappError("");
    setPdfBaixado(true);
  }

  async function compartilharPdf() {
    if (!pdf) return;
    setCompartilhando(true);
    try {
      if (navigator.canShare?.({ files: [pdf] })) {
        await navigator.share({ files: [pdf], text: textoWhatsApp });
        concluirWhatsApp();
      } else {
        // Sem suporte para compartilhar arquivos: baixa o PDF para anexar manualmente.
        downloadReceiptPdf(pdf);
        setWhatsappError("Este navegador não compartilha arquivos. O PDF foi baixado — anexe-o na conversa do WhatsApp.");
      }
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) {
        setWhatsappError("O aparelho não deixou compartilhar o PDF. Use \"Baixar PDF\" e anexe-o na conversa do WhatsApp.");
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
              {cancelada && (
                <div className="receipt-cancelada">
                  <p>*** VENDA CANCELADA ***</p>
                  {v?.cancelada_em && <p className="receipt-detail">em {format(new Date(v.cancelada_em), "dd/MM/yyyy HH:mm", { locale: ptBR })}</p>}
                  <p className="receipt-detail">Não vale como comprovante de pagamento.</p>
                </div>
              )}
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
                {/* Markup confiável montado por cupomItensHtml (texto escapado): o item e, abaixo,
                    as escolhas e a observação recuadas, iguais na tela, na impressão e no PDF. */}
                <tbody dangerouslySetInnerHTML={{ __html: cupomItensHtml(ordenarItensDaVenda<any>((venda as any)?.itens ?? []).map((i: any) => ({
                  descricao: i.produto?.descricao ?? "", quantidade: Number(i.quantidade), preco_unitario: Number(i.preco_unitario),
                  escolhas: i.escolhas ?? null, observacoes: i.observacoes ?? null,
                }))) }} />
              </table>
            </div>
            <div className="receipt-section">
              <Row k="Subtotal" v={fmt(Number((venda as any)?.subtotal ?? 0))} />
              {Number((venda as any)?.desconto ?? 0) > 0 && <Row k="Desconto" v={"-" + fmt(Number((venda as any).desconto))} />}
              {Number((venda as any)?.taxa_entrega ?? 0) > 0 && <Row k="Taxa entrega" v={fmt(Number((venda as any).taxa_entrega))} />}
              {taxaServicoValor > 0 && <Row k="Taxa de serviço - 10%" v={fmt(taxaServicoValor)} />}
              <Row k="TOTAL" v={fmt(Number((venda as any)?.total ?? 0))} bold />
              {pagamentos.length > 0
                ? pagamentos.map((p) => (
                  <div key={p.id}>
                    <Row k={`${cancelada ? "Estornado" : "Pagamento"} ${(ROTULO_FORMA[p.forma] ?? p.forma).toUpperCase()}`} v={(cancelada ? "-" : "") + fmt(p.valor)} />
                    {!cancelada && p.forma === "dinheiro" && p.valor_recebido != null && p.valor_recebido > p.valor && (
                      <>
                        <Row k="Valor recebido" v={fmt(p.valor_recebido)} />
                        <Row k="Troco" v={fmt(p.valor_recebido - p.valor)} />
                      </>
                    )}
                  </div>
                ))
                : !cancelada && (venda as any)?.forma_pagamento && <Row k="Pagamento" v={String((venda as any).forma_pagamento).toUpperCase()} />}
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
          {/* No celular os botões do comprovante têm 40px de altura (toque com o dedo). */}
          <div className="p-2 border-t flex flex-wrap gap-2 shrink-0 [&>button]:h-10 sm:[&>button]:h-8">
            <Button variant="outline" onClick={onClose} className="flex-1" size="sm">Fechar</Button>
            {onVoltar && v?.status === "finalizada" && (
              <Button variant="outline" onClick={() => void voltar()} disabled={reabrindo} className="flex-1" size="sm"><ArrowLeft className="h-4 w-4 mr-2" />{reabrindo ? "Voltando..." : "Voltar"}</Button>
            )}
            <Button onClick={imprimir} className="flex-1" size="sm"><Printer className="h-4 w-4 mr-2" />Imprimir</Button>
            <Button variant="secondary" onClick={prepararWhatsApp} disabled={!v || !empresa || gerandoPdf} className="flex-1" size="sm"><MessageCircle className="h-4 w-4 mr-2" />WhatsApp</Button>
            {v?.status === "finalizada" && (
              <Button variant="destructive" onClick={() => setCancelando("motivo")} disabled={gravandoCancelamento} className="flex-1" size="sm"><Ban className="h-4 w-4 mr-2" />Cancelar venda</Button>
            )}
            {nfceOn && v?.status === "finalizada" && (
              <Button variant="secondary" onClick={() => setConfirmarNfce(true)} disabled={emitindo} size="sm" className="flex-1 whitespace-nowrap">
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
              <DialogTitle>{whatsapp ? "Pedido recebido pelo WhatsApp" : "Cupom pelo WhatsApp"}</DialogTitle>
              <DialogDescription>{peloAparelho ? "O recibo vai em PDF junto com a mensagem: escolha o WhatsApp e a conversa." : "O PDF é baixado e a conversa abre no WhatsApp com a mensagem pronta: é só anexar o PDF e enviar."}</DialogDescription>
            </DialogHeader>
            {gerandoPdf && <p role="status" className="text-sm text-muted-foreground">Gerando PDF do cupom...</p>}
            {whatsappError && <p role="alert" className="text-sm text-destructive">{whatsappError}</p>}
            {whatsapp && <p className="whitespace-pre-line rounded-md bg-muted p-3 text-sm">{whatsapp.texto}</p>}
            {pdf && <p className="break-all text-xs text-muted-foreground">Arquivo: {pdf.name}</p>}
            {pdfBaixado && <p role="status" className="text-sm text-muted-foreground">PDF baixado. Na conversa do WhatsApp, toque no clipe (+), escolha Documento e anexe o PDF.</p>}
            <div className="flex flex-wrap gap-2">
              {peloAparelho ? (
                <Button onClick={compartilharPdf} disabled={!pdf || gerandoPdf || compartilhando} className="h-11 basis-full"><MessageCircle className="h-4 w-4 mr-2" />Compartilhar pelo WhatsApp</Button>
              ) : (
                <Button onClick={baixarEAbrirConversa} disabled={!pdf || gerandoPdf} className="h-11 basis-full whitespace-normal"><MessageCircle className="h-4 w-4 mr-2" />Baixar PDF e abrir WhatsApp</Button>
              )}
              <Button variant="outline" onClick={() => pdf && downloadReceiptPdf(pdf)} disabled={!pdf || gerandoPdf || compartilhando} className="flex-1"><Download className="h-4 w-4 mr-2" />Só baixar PDF</Button>
              <Button variant="secondary" onClick={concluirWhatsApp} disabled={gerandoPdf || compartilhando} className="flex-1">{pdfBaixado ? "Concluir" : "Cancelar"}</Button>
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

      {cancelando === "motivo" && vendaId && (
        <Dialog open onOpenChange={(open) => { if (!open && !gravandoCancelamento) setCancelando(null); }}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle>Cancelar venda nº {v?.numero}</DialogTitle>
              <DialogDescription>O dinheiro, o fiado e o estoque desta venda são estornados no caixa aberto agora.</DialogDescription>
            </DialogHeader>
            <Label htmlFor="cancelamento-motivo">Motivo</Label>
            <Textarea id="cancelamento-motivo" value={motivoCancelamento} onChange={(e) => setMotivoCancelamento(e.target.value)} autoFocus disabled={gravandoCancelamento} />
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1" onClick={() => setCancelando(null)} disabled={gravandoCancelamento}>Voltar</Button>
              <Button variant="destructive" className="flex-1" onClick={confirmarMotivoCancelamento} disabled={gravandoCancelamento}>{gravandoCancelamento ? "Cancelando..." : "Cancelar venda"}</Button>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {cancelando === "autorizacao" && vendaId && (
        <AutorizacaoGerenteDialog
          alvo={{ kind: "venda", id: vendaId, action: "cancelar" }}
          motivos={["cancelamento"]}
          onAutorizado={(token) => void gravarCancelamento(token)}
          onClose={() => setCancelando("motivo")}
        />
      )}

      <AlertDialog open={confirmarNfce} onOpenChange={(o) => !o && setConfirmarNfce(false)}>
        <AlertDialogContent className="max-w-sm">
          <AlertDialogHeader>
            <AlertDialogTitle>NFC-e</AlertDialogTitle>
            <AlertDialogDescription>Deseja emitir NFC-e para esta venda?</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setConfirmarNfce(false)}>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => { setConfirmarNfce(false); emitirNota(); }} autoFocus>Sim</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function Row({ k, v }: { k: string; v: string; bold?: boolean }) {
  return <div className="receipt-row"><span>{k}</span><span>{v}</span></div>;
}
