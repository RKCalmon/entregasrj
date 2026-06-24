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
  const [imagemUrl, setImagemUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [busca, setBusca] = useState("");
  const [selecionados, setSelecionados] = useState<Record<string, boolean>>({});
  const [enviados, setEnviados] = useState<Record<string, boolean>>({});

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

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    const ext = file.name.split(".").pop() || "jpg";
    const path = `divulgacao/${Date.now()}.${ext}`;
    const { error } = await supabase.storage.from("empresa").upload(path, file, { upsert: true });
    if (error) {
      setUploading(false);
      return toast.error("Falha no upload: " + error.message);
    }
    const { data } = await supabase.storage
      .from("empresa")
      .createSignedUrl(path, 60 * 60 * 24 * 365);
    setImagemUrl(data?.signedUrl ?? null);
    setUploading(false);
    toast.success("Imagem enviada");
  }

  function montarTexto() {
    let txt = mensagem.trim();
    if (imagemUrl) txt += (txt ? "\n\n" : "") + imagemUrl;
    return txt;
  }

  function abrirWhats(c: Cliente) {
    const fone = onlyDigits(c.whatsapp || c.telefone || "");
    if (!fone) return;
    const numero = fone.length <= 11 ? `55${fone}` : fone;
    const url = `https://wa.me/${numero}?text=${encodeURIComponent(montarTexto())}`;
    window.open(url, "_blank");
    setEnviados((p) => ({ ...p, [c.id]: true }));
  }

  function abrirTodos() {
    const lista = elegiveis.filter((c) => selecionados[c.id]);
    if (!lista.length) return toast.error("Selecione ao menos um cliente");
    if (!mensagem.trim() && !imagemUrl) return toast.error("Digite uma mensagem ou envie uma imagem");
    lista.forEach((c, i) => {
      setTimeout(() => abrirWhats(c), i * 600);
    });
    toast.success(`Abrindo ${lista.length} conversa(s) no WhatsApp...`);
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
            <Label>Imagem (opcional)</Label>
            <div className="flex items-center gap-3 flex-wrap">
              {imagemUrl && (
                <img
                  src={imagemUrl}
                  alt="Divulgação"
                  className="h-24 w-24 rounded border object-cover"
                />
              )}
              <Label
                htmlFor="div-img"
                className="cursor-pointer inline-flex items-center gap-2 px-3 py-2 rounded-md border bg-background hover:bg-accent text-sm"
              >
                <Upload className="h-4 w-4" />
                {uploading ? "Enviando..." : imagemUrl ? "Trocar imagem" : "Enviar imagem"}
              </Label>
              <Input
                id="div-img"
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleUpload}
                disabled={uploading}
              />
              {imagemUrl && (
                <Button variant="ghost" size="sm" onClick={() => setImagemUrl(null)}>
                  Remover
                </Button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              O link da imagem será incluído automaticamente no final da mensagem.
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
          <Button onClick={abrirTodos} disabled={uploading || totalSelecionados === 0}>
            {uploading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <MessageCircle className="h-4 w-4 mr-2" />}
            Enviar para selecionados ({totalSelecionados})
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
