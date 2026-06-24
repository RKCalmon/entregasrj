import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Upload, MessageCircle, Loader2 } from "lucide-react";
import { onlyDigits } from "@/lib/validators";
import { toast } from "sonner";

interface Cliente {
  id: string;
  nome: string;
  whatsapp: string | null;
  telefone: string | null;
}

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}

export function DivulgacaoDialog({ open, onOpenChange }: Props) {
  const [mensagem, setMensagem] = useState("");
  const [imagemFile, setImagemFile] = useState<File | null>(null);
  const [imagemPreview, setImagemPreview] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [selecionados, setSelecionados] = useState<Record<string, boolean>>({});
  const [enviados, setEnviados] = useState<Record<string, boolean>>({});
  const [enviando, setEnviando] = useState(false);

  const { data: clientes = [] } = useQuery({
    queryKey: ["clientes_divulgacao"],
    queryFn: async () => {
      const { data } = await supabase
        .from("clientes")
        .select("id, nome, whatsapp, telefone")
        .eq("ativo", true)
        .order("nome");
      return (data ?? []) as Cliente[];
    },
    enabled: open,
  });

  useEffect(() => {
    if (!open) {
      setEnviados({});
    }
  }, [open]);

  useEffect(() => {
    if (!imagemFile) {
      setImagemPreview(null);
      return;
    }
    const url = URL.createObjectURL(imagemFile);
    setImagemPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [imagemFile]);

  const elegiveis = useMemo(
    () => clientes.filter((c) => onlyDigits(c.whatsapp || c.telefone || "").length >= 10),
    [clientes],
  );

  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    if (!q) return elegiveis;
    return elegiveis.filter((c) => c.nome.toLowerCase().includes(q));
  }, [elegiveis, busca]);

  const totalSelecionados = Object.values(selecionados).filter(Boolean).length;
  const allChecked = filtrados.length > 0 && filtrados.every((c) => selecionados[c.id]);

  function toggleTodos() {
    const next = { ...selecionados };
    if (allChecked) {
      filtrados.forEach((c) => delete next[c.id]);
    } else {
      filtrados.forEach((c) => (next[c.id] = true));
    }
    setSelecionados(next);
  }

  function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      return toast.error("Selecione um arquivo de imagem.");
    }
    setImagemFile(file);
  }

  function whatsUrl(c: Cliente) {
    const fone = onlyDigits(c.whatsapp || c.telefone || "");
    const numero = fone.length <= 11 ? `55${fone}` : fone;
    return `https://wa.me/${numero}?text=${encodeURIComponent(mensagem.trim())}`;
  }

  async function copiarImagemClipboard(): Promise<boolean> {
    if (!imagemFile) return false;
    try {
      // ClipboardItem precisa de PNG na maioria dos navegadores
      let blob: Blob = imagemFile;
      if (imagemFile.type !== "image/png") {
        const bitmap = await createImageBitmap(imagemFile);
        const canvas = document.createElement("canvas");
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext("2d");
        ctx?.drawImage(bitmap, 0, 0);
        blob = await new Promise<Blob>((res, rej) =>
          canvas.toBlob((b) => (b ? res(b) : rej(new Error("toBlob"))), "image/png"),
        );
      }
      // @ts-expect-error ClipboardItem
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      return true;
    } catch {
      return false;
    }
  }

  async function abrirWhats(c: Cliente) {
    if (!c) return;
    // Mobile / PWA com Web Share Level 2 → abre direto com a imagem anexada
    if (imagemFile && typeof navigator !== "undefined" && (navigator as any).canShare?.({ files: [imagemFile] })) {
      try {
        await (navigator as any).share({
          files: [imagemFile],
          text: mensagem.trim(),
          title: "Divulgação",
        });
        setEnviados((p) => ({ ...p, [c.id]: true }));
        return;
      } catch {
        // usuário cancelou ou navegador bloqueou — segue fallback
      }
    }

    // Desktop: copia a imagem para a área de transferência e abre o chat
    if (imagemFile) {
      const ok = await copiarImagemClipboard();
      if (ok) {
        toast.info("Imagem copiada. Cole no WhatsApp com Ctrl+V (Cmd+V no Mac).", { duration: 6000 });
      } else {
        // último recurso: baixar a imagem para o usuário anexar manualmente
        const a = document.createElement("a");
        a.href = URL.createObjectURL(imagemFile);
        a.download = imagemFile.name || "divulgacao.png";
        a.click();
        toast.info("Imagem baixada. Anexe-a manualmente no WhatsApp.", { duration: 6000 });
      }
    }
    window.open(whatsUrl(c), "_blank");
    setEnviados((p) => ({ ...p, [c.id]: true }));
  }

  async function abrirTodos() {
    const lista = elegiveis.filter((c) => selecionados[c.id]);
    if (!lista.length) return toast.error("Selecione ao menos um cliente");
    if (!mensagem.trim() && !imagemFile) return toast.error("Digite uma mensagem ou envie uma imagem");

    setEnviando(true);
    // Copia a imagem uma única vez antes do loop
    let imagemPronta = false;
    if (imagemFile) {
      imagemPronta = await copiarImagemClipboard();
      if (imagemPronta) {
        toast.info("Imagem copiada. Em cada conversa, cole com Ctrl+V e envie.", { duration: 8000 });
      } else {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(imagemFile);
        a.download = imagemFile.name || "divulgacao.png";
        a.click();
        toast.info("Imagem baixada. Anexe-a manualmente em cada conversa.", { duration: 8000 });
      }
    }

    lista.forEach((c, i) => {
      setTimeout(() => {
        window.open(whatsUrl(c), "_blank");
        setEnviados((p) => ({ ...p, [c.id]: true }));
      }, i * 700);
    });
    toast.success(`Abrindo ${lista.length} conversa(s) no WhatsApp...`);
    setEnviando(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>Mensagem de Divulgação</DialogTitle>
        </DialogHeader>

        <div className="space-y-4 overflow-y-auto pr-1">
          <div className="space-y-2">
            <Label>Mensagem</Label>
            <Textarea
              rows={4}
              value={mensagem}
              onChange={(e) => setMensagem(e.target.value)}
              placeholder="Digite a mensagem que será enviada aos clientes..."
            />
          </div>

          <div className="space-y-2">
            <Label>Imagem (opcional — enviada como anexo)</Label>
            <div className="flex items-center gap-3 flex-wrap">
              {imagemPreview && (
                <img
                  src={imagemPreview}
                  alt="Divulgação"
                  className="h-24 w-24 rounded border object-cover"
                />
              )}
              <Label
                htmlFor="div-img"
                className="cursor-pointer inline-flex items-center gap-2 px-3 py-2 rounded-md border bg-background hover:bg-accent text-sm"
              >
                <Upload className="h-4 w-4" />
                {imagemFile ? "Trocar imagem" : "Selecionar imagem"}
              </Label>
              <Input
                id="div-img"
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleUpload}
              />
              {imagemFile && (
                <Button variant="ghost" size="sm" onClick={() => setImagemFile(null)}>
                  Remover
                </Button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              No celular, a imagem é anexada automaticamente via compartilhamento do WhatsApp.
              No computador, ela é copiada para a área de transferência — basta colar (Ctrl+V) na conversa.
            </p>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <Label>Clientes ({totalSelecionados} selecionado(s) de {elegiveis.length})</Label>
              <Button type="button" variant="outline" size="sm" onClick={toggleTodos}>
                {allChecked ? "Desmarcar todos" : "Selecionar todos"}
              </Button>
            </div>
            <Input
              placeholder="Buscar cliente..."
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
            />
            <ScrollArea className="h-64 border rounded-md">
              <div className="p-2 space-y-1">
                {filtrados.length === 0 && (
                  <p className="text-sm text-muted-foreground text-center py-6">
                    Nenhum cliente com WhatsApp/telefone válido encontrado.
                  </p>
                )}
                {filtrados.map((c) => {
                  const fone = c.whatsapp || c.telefone || "";
                  return (
                    <label
                      key={c.id}
                      className="flex items-center gap-3 p-2 rounded hover:bg-accent cursor-pointer"
                    >
                      <Checkbox
                        checked={!!selecionados[c.id]}
                        onCheckedChange={(v) =>
                          setSelecionados((p) => ({ ...p, [c.id]: !!v }))
                        }
                      />
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium truncate">{c.nome}</div>
                        <div className="text-xs text-muted-foreground">{fone}</div>
                      </div>
                      {enviados[c.id] && (
                        <span className="text-xs text-green-600">aberto</span>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={(e) => {
                          e.preventDefault();
                          abrirWhats(c);
                        }}
                      >
                        <MessageCircle className="h-4 w-4" />
                      </Button>
                    </label>
                  );
                })}
              </div>
            </ScrollArea>
          </div>
        </div>

        <DialogFooter className="mt-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Fechar
          </Button>
          <Button onClick={abrirTodos} disabled={enviando || totalSelecionados === 0}>
            {enviando ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <MessageCircle className="h-4 w-4 mr-2" />}
            Enviar para selecionados ({totalSelecionados})
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
