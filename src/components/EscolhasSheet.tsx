import { useMemo, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  conferirEscolhas,
  gruposDoProduto,
  precoBase,
  previaPreco,
  type CatalogoOpcoes,
  type Embalagem,
  type EscolhaEnviada,
  type GrupoOpcoes,
  type Opcao,
  type RetratoEscolhas,
} from "@/lib/opcoes.shared";

/**
 * Folha de escolhas compartilhada (Bloco 3): grupos de opções, embalagem, observação e quantidade
 * de um produto. O preço é só prévia (previaPreco); quem decide é o banco (item_preco_calcular).
 */

/** Limite da observação do item, o mesmo do banco (0068). */
export const OBSERVACAO_MAX = 140;

const fmt = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

// Quantidade escolhida de cada opção.
function somar(escolhas: EscolhaEnviada[]) {
  const soma = new Map<string, number>();
  for (const e of escolhas) soma.set(e.opcao_id, (soma.get(e.opcao_id) ?? 0) + e.quantidade);
  return soma;
}

const totalDoGrupo = (g: GrupoOpcoes, soma: Map<string, number>) => g.opcoes.reduce((s, o) => s + (soma.get(o.id) ?? 0), 0);

/** Acréscimo da opção com as escolhas atuais: o preço pela outra escolha (o maior), senão o da opção. */
export function acrescimoDaOpcao(o: Opcao, escolhidas: Set<string>): number {
  const condicionais = o.precos.filter((p) => escolhidas.has(p.quando_opcao_id)).map((p) => p.acrescimo);
  return condicionais.length > 0 ? Math.max(...condicionais) : o.acrescimo;
}

/**
 * O estado da folha: os grupos que valem agora, os grupos cheios (já no máximo), a primeira
 * recusa (as mesmas mensagens do banco) e a prévia do preço unitário (base + acréscimos).
 */
export function estadoDaFolha(catalogo: CatalogoOpcoes, produtoId: string, escolhas: EscolhaEnviada[], base = 0): {
  grupos: GrupoOpcoes[]; cheios: string[]; mensagem: string | null; previa: number;
} {
  const grupos = gruposDoProduto(catalogo, produtoId, escolhas);
  const soma = somar(escolhas);
  return {
    grupos,
    cheios: grupos.filter((g) => totalDoGrupo(g, soma) >= g.maximo).map((g) => g.id),
    mensagem: conferirEscolhas(catalogo, produtoId, escolhas),
    previa: previaPreco({ precoBase: base, catalogo, produtoId, escolhas }),
  };
}

/** Tira as escolhas de grupos que deixaram de valer (desmarcar o trio tira o refri), até parar de mudar. */
export function podarEscolhas(catalogo: CatalogoOpcoes, produtoId: string, escolhas: EscolhaEnviada[]): EscolhaEnviada[] {
  let atual = escolhas;
  for (;;) {
    const validas = new Set(gruposDoProduto(catalogo, produtoId, atual).flatMap((g) => g.opcoes.map((o) => o.id)));
    const proxima = atual.filter((e) => validas.has(e.opcao_id));
    if (proxima.length === atual.length) return proxima;
    atual = proxima;
  }
}

/**
 * Prévia do retrato, só para o texto da linha provisória (linhasDasEscolhas) enquanto o banco não
 * responde: os grupos que valem, as opções escolhidas na ordem e o acréscimo de cada uma. Os valores
 * de grupo e o preço base ficam em zero; o retrato que vale é o que o banco grava.
 */
export function retratoDaPrevia(catalogo: CatalogoOpcoes, produtoId: string, escolhas: EscolhaEnviada[],
                                embalagem: Embalagem | null): RetratoEscolhas | null {
  const soma = somar(escolhas);
  const escolhidas = new Set(soma.keys());
  const grupos = gruposDoProduto(catalogo, produtoId, escolhas)
    .map((g) => ({
      grupo_id: g.id, nome: g.nome, tipo: g.tipo, valor: 0,
      opcoes: g.opcoes.filter((o) => soma.has(o.id)).map((o) => ({
        opcao_id: o.id, nome: o.nome, quantidade: soma.get(o.id)!, acrescimo: acrescimoDaOpcao(o, escolhidas), produto_id: null,
      })),
    }))
    .filter((g) => g.opcoes.length > 0);
  if (grupos.length === 0 && !embalagem) return null;
  return {
    v: 1, preco_base: 0, acrescimo: 0,
    embalagem: embalagem ? { id: embalagem.id, nome: embalagem.nome, unidades: embalagem.unidades } : null,
    regra_sabores: grupos.some((g) => g.tipo === "sabores") ? catalogo.regra_sabores : null,
    grupos,
  };
}

export interface ResultadoEscolhas {
  escolhas: EscolhaEnviada[];
  embalagemId: string | null;
  observacao: string | null;
  quantidade: number;
  previa: number;
}

export interface EscolhasSheetProps {
  produto: { id: string; descricao: string; preco_venda: number; preco_loja: number | null };
  catalogo: CatalogoOpcoes;
  modo: "deposito" | "loja";
  inicial?: { escolhas: EscolhaEnviada[]; embalagemId: string | null; observacao: string | null; quantidade: number };
  onConfirmar: (r: ResultadoEscolhas) => void;
  onClose: () => void;
}

export function EscolhasSheet({ produto, catalogo, modo, inicial, onConfirmar, onClose }: EscolhasSheetProps) {
  const [escolhas, setEscolhas] = useState<EscolhaEnviada[]>(() => podarEscolhas(catalogo, produto.id, inicial?.escolhas ?? []));
  const embalagens = useMemo(() => catalogo.embalagens.filter((e) => e.produto_id === produto.id), [catalogo, produto.id]);
  const [embalagemId, setEmbalagemId] = useState<string | null>(() =>
    embalagens.some((e) => e.id === inicial?.embalagemId) ? inicial!.embalagemId : null);
  const [observacao, setObservacao] = useState(inicial?.observacao ?? "");
  const [quantidade, setQuantidade] = useState(Math.max(1, Math.trunc(inicial?.quantidade ?? 1)));

  const embalagem = embalagens.find((e) => e.id === embalagemId) ?? null;
  const base = precoBase(produto, modo, embalagem);
  const estado = estadoDaFolha(catalogo, produto.id, escolhas, base);
  const soma = somar(escolhas);
  const escolhidas = new Set(soma.keys());
  const cheios = new Set(estado.cheios);
  // Nada escolhido ainda num produto com grupo obrigatório: a mensagem geral do spec.
  const mensagem = estado.mensagem && escolhas.length === 0 ? `Escolha as opções de ${produto.descricao}.` : estado.mensagem;

  function mudar(proximas: EscolhaEnviada[]) {
    setEscolhas(podarEscolhas(catalogo, produto.id, proximas));
  }

  function quantidadeDe(o: Opcao) {
    return soma.get(o.id) ?? 0;
  }

  // Rádio: a opção substitui a do grupo; clicar de novo num grupo opcional desmarca.
  function escolherUma(g: GrupoOpcoes, o: Opcao) {
    const doGrupo = new Set(g.opcoes.map((x) => x.id));
    const outras = escolhas.filter((e) => !doGrupo.has(e.opcao_id));
    if (quantidadeDe(o) > 0 && g.minimo === 0) return mudar(outras);
    mudar([...outras, { opcao_id: o.id, quantidade: 1 }]);
  }

  function marcar(o: Opcao, marcado: boolean) {
    const outras = escolhas.filter((e) => e.opcao_id !== o.id);
    mudar(marcado ? [...outras, { opcao_id: o.id, quantidade: 1 }] : outras);
  }

  function contar(o: Opcao, delta: number) {
    const q = quantidadeDe(o) + delta;
    const outras = escolhas.filter((e) => e.opcao_id !== o.id);
    mudar(q > 0 ? [...outras, { opcao_id: o.id, quantidade: q }] : outras);
  }

  function confirmar() {
    if (estado.mensagem) return;
    onConfirmar({
      escolhas: [...soma].map(([opcao_id, q]) => ({ opcao_id, quantidade: q })),
      embalagemId,
      observacao: observacao.trim() || null,
      quantidade,
      previa: estado.previa,
    });
  }

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-lg max-h-[92vh] flex flex-col gap-3 p-4">
        <DialogHeader>
          <DialogTitle>{produto.descricao}</DialogTitle>
          <DialogDescription>Escolha as opções, a observação e a quantidade.</DialogDescription>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto space-y-4 pr-1">
          {embalagens.length > 0 && (
            <section className="space-y-2">
              <p className="text-sm font-semibold">Embalagem</p>
              <div className="flex flex-wrap gap-2">
                {[null, ...embalagens].map((e) => {
                  const ativa = (e?.id ?? null) === embalagemId;
                  return (
                    <Button key={e?.id ?? "unidade"} type="button" size="sm" variant={ativa ? "default" : "outline"}
                            aria-pressed={ativa} onClick={() => setEmbalagemId(e?.id ?? null)}>
                      {e ? `${e.nome} (${e.unidades} un)` : "Unidade"}
                      <span className="ml-1 text-xs opacity-80">{fmt(precoBase(produto, modo, e))}</span>
                    </Button>
                  );
                })}
              </div>
            </section>
          )}

          {estado.grupos.map((g) => {
            const cheio = cheios.has(g.id);
            const radio = g.maximo === 1 && !g.permite_repetir;
            return (
              <section key={g.id} className="space-y-2" role={radio ? "radiogroup" : "group"} aria-label={g.nome}>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold">{g.nome}</p>
                  <Badge variant={g.minimo > 0 ? "default" : "secondary"}>{g.minimo > 0 ? "Obrigatório" : "Opcional"}</Badge>
                  {g.maximo > 1 && <Badge variant="outline">Escolha até {g.maximo}</Badge>}
                </div>
                {g.instrucao && <p className="text-xs text-muted-foreground">{g.instrucao}</p>}
                <div className="divide-y rounded-md border">
                  {g.opcoes.map((o) => {
                    const q = quantidadeDe(o);
                    const acrescimo = acrescimoDaOpcao(o, escolhidas);
                    // Grupo cheio: só as opções já marcadas continuam clicáveis (o rádio troca).
                    const desligada = !radio && cheio && q === 0;
                    const preco = acrescimo > 0 && <span className="text-xs text-muted-foreground">+ {fmt(acrescimo)}</span>;
                    if (g.permite_repetir) {
                      return (
                        <div key={o.id} className={cn("flex items-center gap-2 p-2", desligada && "opacity-50")}>
                          <span className="flex-1 text-sm">{o.nome}</span>
                          {preco}
                          <Button type="button" size="icon" variant="outline" className="h-7 w-7" aria-label={`Menos ${o.nome}`}
                                  disabled={q === 0} onClick={() => contar(o, -1)}>
                            <Minus className="h-3 w-3" />
                          </Button>
                          <span className="w-6 text-center text-sm tabular-nums">{q}</span>
                          <Button type="button" size="icon" variant="outline" className="h-7 w-7" aria-label={`Mais ${o.nome}`}
                                  disabled={cheio} onClick={() => contar(o, 1)}>
                            <Plus className="h-3 w-3" />
                          </Button>
                        </div>
                      );
                    }
                    if (radio) {
                      return (
                        <button key={o.id} type="button" role="radio" aria-checked={q > 0} onClick={() => escolherUma(g, o)}
                                className={cn("flex w-full items-center gap-2 p-2 text-left text-sm", q > 0 && "bg-primary/10")}>
                          <span className={cn("h-4 w-4 shrink-0 rounded-full border border-primary", q > 0 && "border-[5px]")} />
                          <span className="flex-1">{o.nome}</span>
                          {preco}
                        </button>
                      );
                    }
                    return (
                      <label key={o.id} className={cn("flex items-center gap-2 p-2 text-sm", desligada ? "opacity-50" : "cursor-pointer")}>
                        <Checkbox checked={q > 0} disabled={desligada} onCheckedChange={(v) => marcar(o, !!v)} />
                        <span className="flex-1">{o.nome}</span>
                        {preco}
                      </label>
                    );
                  })}
                </div>
              </section>
            );
          })}

          <section className="space-y-1">
            <Label htmlFor="escolhas-observacao">Observação</Label>
            <Textarea id="escolhas-observacao" rows={2} maxLength={OBSERVACAO_MAX} value={observacao}
                      onChange={(e) => setObservacao(e.target.value.slice(0, OBSERVACAO_MAX))} placeholder="Ex.: sem cebola" />
            <p className="text-right text-xs text-muted-foreground">{observacao.length}/{OBSERVACAO_MAX}</p>
          </section>
        </div>

        <DialogFooter className="flex-col gap-2 sm:flex-col sm:space-x-0">
          {mensagem && <p className="text-sm text-destructive" role="alert">{mensagem}</p>}
          <div className="flex items-center gap-2">
            <Button type="button" size="icon" variant="outline" aria-label="Diminuir quantidade"
                    disabled={quantidade <= 1} onClick={() => setQuantidade((q) => Math.max(1, q - 1))}>
              <Minus className="h-4 w-4" />
            </Button>
            <span className="w-8 text-center font-semibold tabular-nums">{quantidade}</span>
            <Button type="button" size="icon" variant="outline" aria-label="Aumentar quantidade"
                    disabled={quantidade >= 1000} onClick={() => setQuantidade((q) => Math.min(1000, q + 1))}>
              <Plus className="h-4 w-4" />
            </Button>
            <Button type="button" className="flex-1" disabled={!!estado.mensagem} onClick={confirmar}>
              Adicionar · {fmt(Math.round(estado.previa * 100) * quantidade / 100)}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
