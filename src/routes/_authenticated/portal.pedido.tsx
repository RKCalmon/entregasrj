import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useEmpresa } from "@/hooks/useEmpresa";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Minus, Plus, ShoppingCart, Trash2, Send } from "lucide-react";
import { BackToPortal } from "@/components/BackToPortal";
import { toast } from "sonner";
import { useMutation } from "@tanstack/react-query";

export const Route = createFileRoute("/_authenticated/portal/pedido")({
  head: () => ({ meta: [{ title: "Fazer pedido — Minha conta" }] }),
  component: FazerPedido,
});

const fmt = (n: number) =>
  Number(n || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

interface Prod {
  id: string;
  descricao: string;
  unidade: string;
  preco_loja: number;
  preco_venda: number;
  categoria_id: string | null;
  categorias?: { nome: string } | null;
}

interface CartItem {
  id: string;
  descricao: string;
  unidade: string;
  preco: number;
  qtd: number;
}

function FazerPedido() {
  const { user } = useAuth();
  const { data: empresa } = useEmpresa();
  const navigate = useNavigate();
  const [cart, setCart] = useState<Record<string, CartItem>>({});
  const [tab, setTab] = useState<"produtos" | "carrinho">("produtos");

  const { data: produtos = [], isLoading } = useQuery({
    queryKey: ["portal-produtos-app"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("produtos")
        .select("id, descricao, unidade, preco_loja, preco_venda, categoria_id, categorias(nome)")
        .eq("ativo", true)
        .eq("mostrar_app", true)
        .order("descricao");
      if (error) throw error;
      return (data ?? []) as Prod[];
    },
  });

  const { data: clienteInfo } = useQuery({
    queryKey: ["portal-cliente-info", user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      const { data: prof } = await supabase
        .from("profiles")
        .select("cpf, nome")
        .eq("id", user!.id)
        .maybeSingle();
      if (prof?.cpf) {
        const { data: c } = await supabase
          .from("clientes")
          .select("id, nome, telefone, logradouro, numero, complemento, bairro, cidade, uf, cep, ponto_referencia, pode_pedir_app")
          .eq("cpf", prof.cpf)
          .maybeSingle();
        if (c) return { ...(c as any), cpf: prof.cpf };
      }
      return prof ? { nome: prof.nome, cpf: prof.cpf } : null;
    },
  });

  const grupos = useMemo(() => {
    const map = new Map<string, { nome: string; itens: Prod[] }>();
    for (const p of produtos) {
      const nome = p.categorias?.nome ?? "Sem categoria";
      const key = nome.toLowerCase();
      if (!map.has(key)) map.set(key, { nome, itens: [] });
      map.get(key)!.itens.push(p);
    }
    const arr = Array.from(map.values());
    arr.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    for (const g of arr) g.itens.sort((a, b) => a.descricao.localeCompare(b.descricao, "pt-BR"));
    return arr;
  }, [produtos]);

  const total = useMemo(
    () => Object.values(cart).reduce((s, i) => s + i.preco * i.qtd, 0),
    [cart],
  );
  const totalItens = Object.values(cart).reduce((s, i) => s + i.qtd, 0);

  function precoDe(p: Prod) {
    return Number(p.preco_loja) > 0 ? Number(p.preco_loja) : Number(p.preco_venda);
  }

  function add(p: Prod) {
    setCart((c) => {
      const cur = c[p.id];
      const preco = precoDe(p);
      return {
        ...c,
        [p.id]: cur
          ? { ...cur, qtd: cur.qtd + 1 }
          : { id: p.id, descricao: p.descricao, unidade: p.unidade, preco, qtd: 1 },
      };
    });
  }
  function dec(id: string) {
    setCart((c) => {
      const cur = c[id];
      if (!cur) return c;
      if (cur.qtd <= 1) {
        const { [id]: _, ...rest } = c;
        return rest;
      }
      return { ...c, [id]: { ...cur, qtd: cur.qtd - 1 } };
    });
  }
  function setQtd(id: string, q: number) {
    setCart((c) => {
      const cur = c[id];
      if (!cur) return c;
      if (q <= 0) {
        const { [id]: _, ...rest } = c;
        return rest;
      }
      return { ...c, [id]: { ...cur, qtd: q } };
    });
  }
  function remove(id: string) {
    setCart((c) => {
      const { [id]: _, ...rest } = c;
      return rest;
    });
  }

  const enviarMut = useMutation({
    mutationFn: async () => {
      if (Object.keys(cart).length === 0) throw new Error("Seu carrinho está vazio.");
      const ci: any = clienteInfo || {};
      const nome = ci.nome || "Cliente";
      const itensJson = Object.values(cart).map((it) => ({
        produto_id: it.id,
        descricao: it.descricao,
        unidade: it.unidade,
        quantidade: it.qtd,
        preco: it.preco,
      }));
      const { error } = await supabase.from("pedidos_app").insert({
        cliente_id: ci.id ?? null,
        cliente_nome: nome,
        cliente_telefone: ci.telefone ?? null,
        cliente_cep: ci.cep ?? null,
        cliente_logradouro: ci.logradouro ?? null,
        cliente_numero: ci.numero ?? null,
        cliente_complemento: ci.complemento ?? null,
        cliente_bairro: ci.bairro ?? null,
        cliente_cidade: ci.cidade ?? null,
        cliente_uf: ci.uf ?? null,
        cliente_ponto_referencia: ci.ponto_referencia ?? null,
        itens: itensJson,
        total,
        status: "pendente",
      } as any);
      if (error) throw new Error(error.message);

      // Notifica a equipe (aparece também como aviso na tela)
      await supabase.from("notificacoes").insert({
        tipo: "novo_pedido_app",
        titulo: "Novo pedido pelo App",
        mensagem: `${nome} enviou um pedido de ${fmt(total)}.`,
      });
    },
    onSuccess: () => {
      toast.success("Pedido enviado! O depósito foi avisado.");
      setCart({});
      setTab("produtos");
      navigate({ to: "/portal/pedidos" });
    },
    onError: (err: any) => toast.error(err?.message ?? "Erro ao enviar o pedido"),
  });

  function enviarPedido() {
    enviarMut.mutate();
  }

  if (clienteInfo && (clienteInfo as any).pode_pedir_app === false) {
    return (
      <div className="space-y-3">
        <BackToPortal />
        <Card>
          <CardContent className="p-6 text-center text-sm text-muted-foreground">
            A opção de fazer pedido pelo app não está habilitada para o seu cadastro.
            Fale com o depósito para liberar.
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <BackToPortal />

      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold">Fazer pedido</h1>
        <Badge variant="secondary" className="text-sm">
          Total: {fmt(total)}
        </Badge>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as any)}>
        <TabsList className="grid grid-cols-2 w-full">
          <TabsTrigger value="produtos">Produtos</TabsTrigger>
          <TabsTrigger value="carrinho">
            <ShoppingCart className="h-4 w-4 mr-1" /> Carrinho
            {totalItens > 0 && (
              <Badge className="ml-2 h-5 px-1.5">{totalItens}</Badge>
            )}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="produtos" className="space-y-4 mt-3">
          {isLoading && <p className="text-sm text-muted-foreground">Carregando...</p>}
          {!isLoading && grupos.length === 0 && (
            <p className="text-sm text-muted-foreground">Nenhum produto disponível.</p>
          )}
          {grupos.map((g) => (
            <div key={g.nome} className="space-y-2">
              <h2 className="text-sm font-semibold uppercase text-muted-foreground border-b pb-1">
                {g.nome}
              </h2>
              <div className="space-y-2">
                {g.itens.map((p) => {
                  const cur = cart[p.id];
                  return (
                    <Card key={p.id}>
                      <CardContent className="p-3 flex items-center gap-3">
                        <div className="flex-1 min-w-0">
                          <p className="font-medium text-sm truncate">{p.descricao}</p>
                          <p className="text-xs text-muted-foreground">
                            {fmt(precoDe(p))} / {p.unidade}
                          </p>
                        </div>
                        {cur ? (
                          <div className="flex items-center gap-1">
                            <Button size="icon" variant="outline" className="h-8 w-8" onClick={() => dec(p.id)}>
                              <Minus className="h-3 w-3" />
                            </Button>
                            <Input
                              className="w-14 h-8 text-center"
                              inputMode="numeric"
                              value={cur.qtd}
                              onChange={(e) => setQtd(p.id, Number(e.target.value) || 0)}
                            />
                            <Button size="icon" variant="outline" className="h-8 w-8" onClick={() => add(p)}>
                              <Plus className="h-3 w-3" />
                            </Button>
                          </div>
                        ) : (
                          <Button size="sm" onClick={() => add(p)}>
                            <Plus className="h-4 w-4 mr-1" /> Adicionar
                          </Button>
                        )}
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            </div>
          ))}
        </TabsContent>

        <TabsContent value="carrinho" className="space-y-3 mt-3">
          {Object.values(cart).length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-6">
              Seu carrinho está vazio.
            </p>
          ) : (
            <>
              {Object.values(cart).map((it) => (
                <Card key={it.id}>
                  <CardContent className="p-3 flex items-center gap-2">
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-sm truncate">{it.descricao}</p>
                      <p className="text-xs text-muted-foreground">
                        {fmt(it.preco)} × {it.qtd} {it.unidade} = <strong>{fmt(it.preco * it.qtd)}</strong>
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button size="icon" variant="outline" className="h-8 w-8" onClick={() => dec(it.id)}>
                        <Minus className="h-3 w-3" />
                      </Button>
                      <Input
                        className="w-14 h-8 text-center"
                        inputMode="numeric"
                        value={it.qtd}
                        onChange={(e) => setQtd(it.id, Number(e.target.value) || 0)}
                      />
                      <Button
                        size="icon"
                        variant="outline"
                        className="h-8 w-8"
                        onClick={() => setCart((c) => ({ ...c, [it.id]: { ...it, qtd: it.qtd + 1 } }))}
                      >
                        <Plus className="h-3 w-3" />
                      </Button>
                      <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => remove(it.id)}>
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </>
          )}

          <Card className="sticky bottom-0 border-primary/40">
            <CardContent className="p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Total do seu pedido</span>
                <span className="text-lg font-bold">{fmt(total)}</span>
              </div>
              <Button className="w-full" onClick={enviarPedido} disabled={totalItens === 0 || enviarMut.isPending}>
                <Send className="h-4 w-4 mr-2" /> {enviarMut.isPending ? "Enviando..." : "Fazer o pedido"}
              </Button>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
