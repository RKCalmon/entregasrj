import { formatarReais } from "@/lib/dinheiro-br";
import { ehTagSemGelo } from "@/lib/sem-gelo";
import { atualizarPrecoDoItemDoPedido, chaveCarrinhoPedido, chaveDoItemCarrinho, completarModoDoCarrinho, incluirItemCarrinho, limiteDaObservacao, itensParaPedido, lerCarrinhoPedido, quantidadeDoProdutoNoCarrinho, quantidadeItemCarrinho, precoMudouNoCarrinhoAtual, rotuloDoItemCarrinho, valorItemCarrinho, type ItemCarrinhoPedido, type ModoPrecoCarrinho } from "@/lib/carrinho-pedido";
import { linhasDasEscolhas, precoAPartirDe, precoBase, type CatalogoOpcoes } from "@/lib/opcoes.shared";
import { temEscolhas } from "@/lib/opcoes-catalogo";
import { precoVariaComEscolhas } from "@/lib/cardapio";
import { EscolhasSheet, retratoDaPrevia } from "@/components/EscolhasSheet";
import { createFileRoute, useNavigate, useRouterState, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useDepositoAtual } from "@/hooks/useDepositoAtual";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { limparDepositoSelecionado, getDepositoSelecionado, setDepositoSelecionado, subscribeDeposito } from "@/hooks/depositoStore";
import { useAuth } from "@/hooks/useAuth";
import { listarPortalPedidoDados } from "@/lib/portal-publico.functions";
import { filtrarProdutosDaTag, decisaoDeAberturaDaTag } from "@/lib/produtos-tags";
import { useDisponibilidadeEntregas } from "@/hooks/useDisponibilidadeEntregas";
import { useCatalogoRefresh } from "@/hooks/useRealtimeRefresh";
import { AvisoEntregas } from "@/components/AvisoEntregas";
import { AtivarAvisosPush } from "@/components/AtivarAvisosPush";
import { MENSAGEM_ENTREGAS_PAUSADAS, podeReceberEntregas } from "@/lib/disponibilidade-entregas";
import { entrarComCandidato, resolverLoginIdentificador, type CandidatoLogin } from "@/lib/auth-login.functions";
import { emailDeIdentificador } from "@/lib/auth-login.shared";
import { erroSenhaCadastro } from "@/lib/cadastro-senha";
import { cadastrarClientePublico } from "@/lib/cadastro-publico.functions";
import { identificarCelularPedido, enviarPedidoConvidado } from "@/lib/pedido-convidado.functions";
import { enviarPedidoCliente, meuSolicitantePedidoFn } from "@/lib/pedido.functions";
import { bloqueioDoPedido, type SolicitanteDaTela } from "@/lib/pedido.shared";
import { sincronizarDepositosCliente } from "@/lib/depositos.functions";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { MSG_FORA_DA_AREA, criarTravaDeEnvio, dialogoTaxaMudou, type TaxaMudou } from "@/lib/taxa-mudou.shared";
import { CurrencyInput } from "@/components/CurrencyInput";
import { DocumentoInput } from "@/components/DocumentoInput";
import { EnderecoFields, emptyEndereco, type EnderecoData } from "@/components/EnderecoFields";
import {
  Send,
  ChevronRight,
  ArrowLeft,
  MapPin,
  LocateFixed,
} from "lucide-react";
import { PasswordInput } from "@/components/PasswordInput";
import { formatCPF, formatPhone, isValidCPF, onlyDigits, formatCEP } from "@/lib/validators";
import { calcularDistanciaKm, obterLocalizacaoAtual, reverseGeocode } from "@/lib/distancia-entrega";
import { avaliarTaxaEntrega } from "@/lib/taxa-entrega";
import { useDistanciasDepositos, formatarKm } from "@/hooks/useDistanciasDepositos";
import { useTelefoneCadastro } from "@/hooks/useTelefoneCadastro";
import { useCampoEmFoco } from "@/hooks/useCampoEmFoco";
import { CorDaLoja, TemaLoja, headLoja } from "@/components/loja/TemaLoja";
import { CabecalhoLoja } from "@/components/loja/CabecalhoLoja";
import { BarraCarrinho } from "@/components/loja/BarraCarrinho";
import { Contador } from "@/components/loja/Contador";
import { ChipsCategorias } from "@/components/loja/ChipsCategorias";
import { ordenarCategorias } from "@/lib/categorias-ordem";
import { BlocosOpcao } from "@/components/loja/BlocosOpcao";
import { LinhaProdutoDeposito } from "@/components/loja/LinhaProdutoDeposito";
import { fatosDaLoja, resumoBarraCarrinho } from "@/lib/loja-visual";

import { buscarCEP } from "@/lib/api/brasil";
import { toast } from "sonner";

/** R27: o servidor recusou porque a taxa vista não é a calculada; a tela já guardou a certa. */
class TaxaMudouError extends Error {
  constructor(mensagem: string, readonly taxa: TaxaMudou) {
    super(mensagem);
    this.name = "TaxaMudouError";
  }
}

/** Chave da taxa confirmada pelo servidor: o endereço salvo pelo id; o novo pelo conteúdo. */
function chaveTaxaConvidado(e: { enderecoId?: string; cep: string | null; logradouro: string | null; numero: string | null; bairro: string | null; cidade: string | null; uf: string | null }): string {
  return e.enderecoId ?? JSON.stringify([e.cep, e.logradouro, e.numero, e.bairro, e.cidade, e.uf]);
}

/** "O preço mudou" (spec, risco 1): o servidor devolveu o preço do banco de um item do carrinho. */
type PrecoMudou = { descricao: string; anterior: number; nova: number };
class PrecoMudouError extends Error {
  constructor(mensagem: string, readonly preco: PrecoMudou) {
    super(mensagem);
    this.name = "PrecoMudouError";
  }
}

class ForaDaAreaError extends Error {
  constructor() {
    super("fora_da_area");
    this.name = "ForaDaAreaError";
  }
}

/** Visitante do pedido pelo link: celular, primeiro nome e endereços resumidos. */
type Convidado = { celular: string; nome: string; enderecos: Array<{ id: string; resumo: string }> };

type AvaliacaoTaxa = ReturnType<typeof avaliarTaxaEntrega>;

interface EnderecoEntrega {
  id?: string; // undefined = endereço principal do cadastro
  /** Usuário logado: o endereço principal do cadastro (cliente ou equipe), lido no servidor. */
  principal?: boolean;
  /** Usuário logado (cliente), endereço novo: o servidor salva na lista dele depois do pedido. */
  salvar?: boolean;
  /** Pedido pelo link: endereço salvo, completado no servidor (o navegador só tem o resumo). */
  enderecoId?: string;
  rotulo?: string | null;
  cep: string | null;
  logradouro: string | null;
  numero: string | null;
  complemento: string | null;
  bairro: string | null;
  cidade: string | null;
  uf: string | null;
  ponto_referencia: string | null;
}


export const Route = createFileRoute("/portal/pedido")({
  validateSearch: (search: Record<string, unknown>) => ({
    d: typeof search.d === "string" ? search.d : undefined,
  }),
  head: () => ({ meta: [
    { title: "Fazer pedido — Entregas.net.br" },
    { name: "description", content: "Escolha uma tag e os produtos do estabelecimento para seu pedido de entrega." },
    { property: "og:title", content: "Fazer pedido — Entregas.net.br" },
    { property: "og:description", content: "Bebidas e lanches do estabelecimento, organizados por tags e categorias." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
    ...headLoja("deposito").meta,
  ], links: headLoja("deposito").links }),
  component: FazerPedidoRota,
});

// Wrapper da rota /portal/pedido: resolve o estabelecimento pela busca (?d=slug).
// A mesma tela atende também ao link público /pedidos/$slug (ver pedidos.$slug.tsx).
function FazerPedidoRota() {
  const { d } = Route.useSearch();
  return <TemaLoja estilo="deposito"><FazerPedido slugRota={d} /></TemaLoja>;
}

const fmt = (n: number) => formatarReais(n);

const formasPagamento = [
  { value: "dinheiro", label: "Dinheiro" },
  { value: "pix", label: "PIX" },
  { value: "debito", label: "Débito" },
  { value: "credito", label: "Crédito" },
];

interface Prod {
  id: string;
  descricao: string;
  unidade: string;
  preco_loja: number;
  preco_venda: number;
  categoria_id: string | null;
  subcategoria_id: string | null;
  tags: string[];
  detalhes?: string | null;
  imagem_url?: string | null;

}
interface Cat { id: string; nome: string; ordem?: number | null; }
interface Sub { id: string; nome: string; categoria_id: string; }
type CartItem = ItemCarrinhoPedido;

type View =
  | { kind: "categorias" }
  | { kind: "subcategorias"; categoriaId: string }
  | { kind: "produtos"; categoriaId: string; subcategoriaId: string | null }
  | { kind: "carrinho" };

type IdentStep = "phone" | "escolher" | "login" | "cadastro";

const emptyCadastro = {
  senha: "", confirmarSenha: "",
  nome: "", cpf: "", telefone: "", whatsapp: "",
  ponto_referencia: "", ...emptyEndereco,
};

export function FazerPedido({ slugRota, abrirCarrinhoInicial = false }: { slugRota?: string | null; abrirCarrinhoInicial?: boolean }) {
  const { user, profile, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  // Teclado do celular aberto: a barra fixa do carrinho some (iOS).
  const campoEmFoco = useCampoEmFoco();
  // Estabelecimento pela rota do link público (/pedidos/$slug) ou pela busca (?d=slug).
  const slugDeposito = slugRota ?? null;
  // Ao trocar de estabelecimento, preserva o endereço atual: no link público fica /pedidos/$slug.
  function escolherDeposito(slug: string) {
    if (pathname.startsWith("/pedidos/")) {
      navigate({ to: "/pedidos/$slug", params: { slug }, replace: true });
    } else {
      navigate({ to: "/portal/pedido", search: { d: slug }, replace: true });
    }
  }
  const carregarDados = useServerFn(listarPortalPedidoDados);
  const resolver = useServerFn(resolverLoginIdentificador);
  const entrarServidor = useServerFn(entrarComCandidato);
  const cadastrar = useServerFn(cadastrarClientePublico);
  const identificarCelular = useServerFn(identificarCelularPedido);
  const enviarConvidado = useServerFn(enviarPedidoConvidado);
  const enviarCliente = useServerFn(enviarPedidoCliente);
  const carregarSolicitante = useServerFn(meuSolicitantePedidoFn);
  const sincronizarDepositos = useServerFn(sincronizarDepositosCliente);
  // Pedido pelo link do estabelecimento sem login: cliente identificado só pelo celular.
  // O servidor devolve só o primeiro nome e os endereços resumidos (rua · bairro).
  const [convidado, setConvidado] = useState<Convidado | null>(null);
  // R27: taxas devolvidas pelo servidor (pedido pelo link ou logado), mostradas e usadas no reenvio.
  const [taxasServidor, setTaxasServidor] = useState<Record<string, number>>({});
  const [pedidoEnviadoResumo, setPedidoEnviadoResumo] = useState<{ taxa_entrega: number; total: number } | null>(null);
  // D2: a taxa mudou no servidor; o diálogo pede a confirmação antes de reenviar.
  const [taxaMudou, setTaxaMudou] = useState<(TaxaMudou & { endereco: EnderecoEntrega; convidado?: Convidado | null }) | null>(null);
  // "O preço mudou": a linha já recebeu o preço do banco; o diálogo pede a conferência antes de reenviar.
  const [precoMudou, setPrecoMudou] = useState<(PrecoMudou & { endereco: EnderecoEntrega; convidado?: Convidado | null }) | null>(null);
  // Folha de escolhas aberta (produto com grupo de opções ou embalagem).
  const [folha, setFolha] = useState<{ produto: Prod; modo: ModoPrecoCarrinho } | null>(null);

  const [view, setView] = useState<View>({ kind: "categorias" });
  const [tagAtual, setTagAtual] = useState<{ id: string; nome: string; modo_preco: string } | null>(null);
  const [formaPagto, setFormaPagto] = useState<string>("");
  const [trocoPara, setTrocoPara] = useState<string>("");


  // Identificação (anônimo)
  const [identOpen, setIdentOpen] = useState(false);
  const [identStep, setIdentStep] = useState<IdentStep>("phone");
  const [identTelefone, setIdentTelefone] = useState("");
  const [identSenha, setIdentSenha] = useState("");
  const [identEmail, setIdentEmail] = useState(""); // e-mail da conta recém-cadastrada (login no navegador)
  const [identToken, setIdentToken] = useState(""); // escolha opaca da busca (login no servidor)
  const [identCandidatos, setIdentCandidatos] = useState<CandidatoLogin[]>([]);
  const [identLoading, setIdentLoading] = useState(false);
  const [cad, setCad] = useState({ ...emptyCadastro });

  // Confirmação de endereço de entrega
  const [addrOpen, setAddrOpen] = useState(false);
  const [addrStep, setAddrStep] = useState<"select" | "novo">("select");
  const [novoEnd, setNovoEnd] = useState<EnderecoData & { ponto_referencia: string; rotulo: string }>({
    ...emptyEndereco, ponto_referencia: "", rotulo: "",
  });
  const [novoCepLoading, setNovoCepLoading] = useState(false);

  // 1) Dados públicos para catálogo (funciona logado ou não)
  const { data: dadosPublicos, isLoading: loadingPub, isError: erroPub, refetch: recarregarPub } = useQuery({
    queryKey: ["portal-pedido-publico", slugDeposito ?? null],
    queryFn: () => carregarDados({ data: { slug: slugDeposito ?? undefined } }),
  });
  const depositoAtual = (dadosPublicos as any)?.deposito ?? null;
  const telefoneCadastro = useTelefoneCadastro(depositoAtual?.slug, cad.telefone, identOpen && identStep === "cadastro");
  const { data: disponivel, refetch: conferirDisponibilidade } = useDisponibilidadeEntregas(depositoAtual?.id);

  // Tempo real: catálogo, tags e disponibilidade de entregas atualizam na hora, pelo aviso
  // sem dados do canal catalogo:<loja> (cliente e visitante não leem essas tabelas).
  useCatalogoRefresh(depositoAtual?.id, [["portal-pedido-publico"], ["disponibilidade-entregas"]]);
  const todosDepositos: Array<{ id: string; nome: string; slug: string; logo_url?: string | null }> =
    (dadosPublicos as any)?.depositos ?? [];

  // Estabelecimentos em que o cliente logado está cadastrado
  const { data: meusDepositosIds } = useQuery({
    queryKey: ["portal-meus-depositos", user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      const { data } = await supabase
        .from("usuario_depositos")
        .select("deposito_id")
        .eq("user_id", user!.id);
      return (data ?? []).map((r: any) => r.deposito_id as string);
    },
  });

  const depositosDisponiveis = user
    ? todosDepositos.filter((d) => (meusDepositosIds ?? []).includes(d.id))
    : todosDepositos;

  // Estabelecimento já escolhido no login: entra direto nele, sem tela de escolha.
  const selecionadoId = useSyncExternalStore(subscribeDeposito, getDepositoSelecionado, () => null);
  const depositoAlvo = useMemo(() => {
    if (user && !meusDepositosIds) return null;
    if (user && selecionadoId) {
      return depositosDisponiveis.find((d) => d.id === selecionadoId) ?? null;
    }
    return depositosDisponiveis.length === 1 ? depositosDisponiveis[0] : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, selecionadoId, meusDepositosIds, dadosPublicos]);

  // ============ Carrinho persistido ============
  // Os itens continuam salvos quando o cliente sai da tela do pedido;
  // só saem quando ele exclui o item ou finaliza a compra.
  const cartKey = chaveCarrinhoPedido(depositoAtual?.id ?? depositoAlvo?.id ?? slugDeposito ?? "default");
  const [cartState, setCartState] = useState<{ key: string; items: Record<string, CartItem> }>({ key: "", items: {} });
  const cartVazio = useRef<Record<string, CartItem>>({}).current;
  const cart = cartState.key === cartKey ? cartState.items : cartVazio;

  function setCart(updater: Record<string, CartItem> | ((c: Record<string, CartItem>) => Record<string, CartItem>)) {
    setCartState((s) => {
      const atual = s.key === cartKey ? s.items : {};
      const itens = typeof updater === "function" ? updater(atual) : updater;
      return { key: cartKey, items: itens };
    });
  }

  // Recupera o carrinho salvo deste estabelecimento ao abrir a tela (ou ao trocar de estabelecimento).
  useEffect(() => {
    let itens: Record<string, CartItem> = {};
    try {
      // Carrinho antigo (chave = produto): ganha o modo pelo preço quando o produto é conhecido.
      itens = lerCarrinhoPedido(window.localStorage.getItem(cartKey), (dadosPublicos?.produtos ?? []) as Prod[]);
    } catch {
      itens = {};
    }
    setCartState({ key: cartKey, items: itens });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartKey]);

  // Os produtos chegaram depois da leitura: a linha antiga sem modo ganha o modo agora e junta com a
  // linha nova do mesmo produto (sem duplicar). Devolve o mesmo objeto quando não há o que converter.
  const produtosDoPedido = dadosPublicos?.produtos as Prod[] | undefined;
  useEffect(() => {
    if (!produtosDoPedido?.length) return;
    setCartState((s) => {
      if (s.key !== cartKey) return s;
      const items = completarModoDoCarrinho(s.items, produtosDoPedido);
      return items === s.items ? s : { key: s.key, items };
    });
  }, [cartKey, produtosDoPedido]);

  // Guarda o carrinho no aparelho para ele sobreviver à saída da tela do pedido.
  useEffect(() => {
    if (cartState.key !== cartKey) return;
    try {
      if (Object.keys(cartState.items).length > 0) {
        window.localStorage.setItem(cartKey, JSON.stringify(cartState.items));
      } else {
        window.localStorage.removeItem(cartKey);
      }
    } catch {
      // sem armazenamento disponível: o carrinho segue apenas nesta sessão
    }
  }, [cartState, cartKey]);


  useEffect(() => {
    if (loadingPub || depositoAtual || slugDeposito) return;
    if (depositoAlvo) {
      escolherDeposito(depositoAlvo.slug);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadingPub, depositoAtual, slugDeposito, depositoAlvo, navigate]);


  const produtos: Prod[] = (dadosPublicos?.produtos ?? []) as Prod[];
  // Grupos, opções e embalagens da loja (catalogo_opcoes), vindos junto com os produtos.
  const opcoes: CatalogoOpcoes = (dadosPublicos as any)?.opcoes ?? { regra_sabores: "maior", grupos: [], vinculos: [], embalagens: [] };
  const categorias: Cat[] = (dadosPublicos?.categorias ?? []) as Cat[];
  const subcategorias: Sub[] = (dadosPublicos?.subcategorias ?? []) as Sub[];
  const tags: Array<{ id: string; nome: string; modo_preco: string }> =
    ((dadosPublicos as any)?.tags ?? []) as Array<{ id: string; nome: string; modo_preco: string }>;
  const tagsBotoes = tags;
  // Sem tags cadastradas/habilitadas: o catálogo abre direto nas categorias com todos os produtos.
  const semTags = !loadingPub && tagsBotoes.length === 0;
  const produtosDaTagPara = (tagId: string | undefined) =>
    filtrarProdutosDaTag(produtos, tags.some((t) => t.id === tagId) ? tagId : null);
  const produtosDaTag = useMemo(
    () => (semTags ? produtos : produtosDaTagPara(tagAtual?.id)),
    [produtos, tags, tagAtual?.id, semTags],
  );
  const catalogoAberto = tagAtual !== null || semTags;
  const taxaEntrega = Number(dadosPublicos?.taxaEntrega ?? 0);
  const distanciaMaximaKm = Number(dadosPublicos?.distanciaMaximaKm ?? 0);
  // Faixas de taxa por distância configuradas no estabelecimento (Entregas → Taxa de entrega por distância).
  const faixasEntrega: Array<{ km: number; taxa: number }> =
    ((dadosPublicos as any)?.faixasEntrega ?? []) as Array<{ km: number; taxa: number }>;
  const usaFaixas = faixasEntrega.length > 0;
  const enderecoDeposito = dadosPublicos?.enderecoDeposito ?? null;
  const [foraAreaOpen, setForaAreaOpen] = useState(false);



  // 2) Quem pede (usuário logado) e os endereços dele nesta loja, pela mesma regra do envio
  //    (R30): cliente ligado à conta com permissão de app; senão, o cadastro da equipe.
  const qc = useQueryClient();
  const lojaAtiva = useDepositoAtual();
  // Antes, a mesma sincronização de lojas do portal (sincronizarDepositosCliente): o cadastro
  // achado pelo CPF ou pelo celular de login, ainda não ligado à conta, passa a valer aqui.
  // Uma vez por conta na página. A falha não vira "sem cadastro": a consulta tenta de novo e,
  // se continuar falhando, a tela mostra a falha com "Tentar novamente" (bloqueioDoPedido).
  const sincronizacao = useQuery({
    queryKey: ["sincronizar-depositos-cliente", user?.id],
    enabled: !!user?.id,
    staleTime: Infinity,
    retry: 2,
    queryFn: async () => {
      await sincronizarDepositos({});
      void qc.invalidateQueries({ queryKey: ["portal-meus-depositos"] });
      void qc.invalidateQueries({ queryKey: ["meus_depositos"] });
      return true;
    },
  });
  const solicitanteQuery = useQuery({
    queryKey: ["portal-solicitante", user?.id, depositoAtual?.id],
    enabled: !!user?.id && !!depositoAtual?.id && sincronizacao.isSuccess,
    queryFn: () => carregarSolicitante({ data: { depositoId: depositoAtual!.id } }),
  });
  const solicitante = solicitanteQuery.data;
  const solicitanteOk = solicitante?.ok ? (solicitante as Extract<SolicitanteDaTela, { ok: true }>) : null;
  const bloqueio = user ? bloqueioDoPedido({
    sincronizacaoFalhou: sincronizacao.isError,
    solicitanteFalhou: solicitanteQuery.isError && !solicitante,
    solicitante,
  }) : null;

  const enderecosDisponiveis: EnderecoEntrega[] = useMemo(() => {
    const list: EnderecoEntrega[] = [];
    if (!user && convidado) {
      // Endereço salvo do pedido pelo link: só rua e bairro; a cidade da loja ajuda a estimar a taxa.
      for (const e of convidado.enderecos) {
        const [logradouro, bairro] = e.resumo.split(" · ");
        list.push({
          id: e.id, enderecoId: e.id, rotulo: e.resumo,
          cep: null, logradouro: logradouro || null, numero: null, complemento: null, bairro: bairro || null,
          cidade: enderecoDeposito?.cidade ?? null, uf: enderecoDeposito?.uf ?? null, ponto_referencia: null,
        });
      }
      return list;
    }
    const ci = solicitanteOk?.principal ?? null;
    if (ci?.logradouro) {
      list.push({
        rotulo: "Endereço principal", principal: true,
        cep: ci.cep ?? null, logradouro: ci.logradouro ?? null, numero: ci.numero ?? null,
        complemento: ci.complemento ?? null, bairro: ci.bairro ?? null, cidade: ci.cidade ?? null,
        uf: ci.uf ?? null, ponto_referencia: ci.ponto_referencia ?? null,
      });
    }
    for (const e of solicitanteOk?.extras ?? []) {
      list.push({
        id: e.id, rotulo: e.rotulo ?? null,
        cep: e.cep, logradouro: e.logradouro, numero: e.numero,
        complemento: e.complemento, bairro: e.bairro, cidade: e.cidade,
        uf: e.uf, ponto_referencia: e.ponto_referencia,
      });
    }
    return list;
  }, [solicitanteOk, convidado, user, enderecoDeposito]);

  // Calcula antes de abrir o carrinho; mudanças de endereço/faixas não reutilizam taxas antigas.
  const { data: avaliacoesCalculadas = {}, isFetching: calculandoTaxa } = useQuery({
    queryKey: ["portal-taxas-enderecos", depositoAtual?.id, enderecoDeposito,
      enderecosDisponiveis, faixasEntrega, taxaEntrega, distanciaMaximaKm],
    enabled: !!depositoAtual && enderecosDisponiveis.length > 0,
    queryFn: async () => {
      const resultados: Record<string, AvaliacaoTaxa> = {};
      for (const [idx, endereco] of enderecosDisponiveis.entries()) {
        const distancia = (usaFaixas || distanciaMaximaKm > 0) && enderecoDeposito
          ? await calcularDistanciaKm(enderecoDeposito, endereco) : null;
        resultados[endereco.id ?? `principal-${idx}`] = avaliarTaxaEntrega(
          distancia, faixasEntrega, taxaEntrega, distanciaMaximaKm,
        );
      }
      return resultados;
    },
  });
  // Taxa confirmada pelo servidor vale sobre a estimativa do navegador (R27).
  const avaliacoes: Record<string, AvaliacaoTaxa> = { ...avaliacoesCalculadas };
  for (const [idx, e] of enderecosDisponiveis.entries()) {
    const confirmada = taxasServidor[chaveTaxaConvidado(e)];
    if (confirmada !== undefined) avaliacoes[e.id ?? `principal-${idx}`] = { status: "disponivel", taxa: confirmada, fora: false };
  }
  const primeiroEndereco = enderecosDisponiveis[0];
  const taxaAtual = primeiroEndereco
    ? avaliacoes[primeiroEndereco.id ?? "principal-0"]
    : avaliarTaxaEntrega(null, faixasEntrega, taxaEntrega, distanciaMaximaKm);
  const taxaExibida = taxaAtual?.status === "disponivel" ? taxaAtual.taxa : null;
  const textoTaxa = taxaAtual?.fora ? "Fora da área de entrega"
    : taxaExibida !== null ? fmt(taxaExibida)
    : calculandoTaxa ? "Calculando..."
    : !primeiroEndereco ? "Confirme o endereço" : "Não foi possível calcular";

  // Distância entre o cliente e cada estabelecimento disponível
  const { distancias, carregando: carregandoDist, usouGeolocalizacao } = useDistanciasDepositos(
    depositosDisponiveis as any,
    enderecosDisponiveis[0]
      ? {
          cep: enderecosDisponiveis[0].cep,
          logradouro: enderecosDisponiveis[0].logradouro,
          numero: enderecosDisponiveis[0].numero,
          bairro: enderecosDisponiveis[0].bairro,
          cidade: enderecosDisponiveis[0].cidade,
          uf: enderecosDisponiveis[0].uf,
        }
      : null,
  );


  const catsComProdutos = useMemo(() => {
    const catIds = new Set(produtosDaTag.map((p) => p.categoria_id).filter(Boolean) as string[]);
    // Ordem escolhida pela loja (categorias.ordem); empate pelo nome.
    return ordenarCategorias(categorias.filter((c) => catIds.has(c.id)));
  }, [produtosDaTag, categorias]);

  const subsDaCategoria = (catId: string) => {
    const subIds = new Set(
      produtosDaTag.filter((p) => p.categoria_id === catId).flatMap((p) => p.subcategoria_id ? [p.subcategoria_id] : []),
    );
    return subcategorias
      .filter((s) => s.categoria_id === catId && subIds.has(s.id))
      .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  };
  const produtosSemSub = (catId: string) => produtosDaTag.filter((p) => p.categoria_id === catId && !p.subcategoria_id);

  // Tag com uma única categoria: o botão da categoria é pulado na abertura.
  const umaCategoriaSo = catsComProdutos.length === 1;

  function abrirCategoria(id: string) {
    const subs = subsDaCategoria(id);
    const sem = produtosSemSub(id);
    if (subs.length === 0) setView({ kind: "produtos", categoriaId: id, subcategoriaId: null });
    else if (sem.length === 0 && subs.length === 1)
      setView({ kind: "produtos", categoriaId: id, subcategoriaId: subs[0].id });
    else setView({ kind: "subcategorias", categoriaId: id });
  }

  function voltarParaTags() {
    setTagAtual(null);
    setView({ kind: "categorias" });
  }

  function abrirTag(t: { id: string; nome: string; modo_preco: string }) {
    setTagAtual(t);
    setView(decisaoDeAberturaDaTag(produtos, categorias, subcategorias, t.id));
  }

  const subtotal = useMemo(
    () => Object.values(cart).reduce((s, i) => s + valorItemCarrinho(i), 0),
    [cart],
  );
  const total = subtotal + (taxaExibida ?? 0);
  const totalItens = Object.values(cart).reduce((s, i) => s + quantidadeItemCarrinho(i), 0);

  // Modo de preço da linha: o da tag (sem tags, "loja"). Sem preço de depósito, o produto é
  // cobrado pelo de loja, como a tela sempre mostrou; o modo vai junto para o servidor.
  function modoDe(p: Prod): ModoPrecoCarrinho {
    if (semTags || tagAtual?.modo_preco === "loja") return "loja";
    return Number(p.preco_venda) > 0 ? "deposito" : "loja";
  }
  function precoDe(p: Prod) {
    return precoBase({ preco_venda: Number(p.preco_venda), preco_loja: Number(p.preco_loja) }, modoDe(p));
  }
  // A linha do produto sem escolhas (a que os botões + e − do cartão mexem).
  function linhaSimplesDe(p: Prod) {
    return chaveDoItemCarrinho({ produto_id: p.id, modo_preco: modoDe(p), sem_gelo: ehTagSemGelo(tagAtual) });
  }

  function add(p: Prod) {
    if (temEscolhas(opcoes, p.id)) { setFolha({ produto: p, modo: modoDe(p) }); return; }
    setCart((c) => incluirItemCarrinho(c, {
      produto_id: p.id, descricao: p.descricao, unidade: p.unidade, preco: precoDe(p), modo_preco: modoDe(p),
      sem_gelo: ehTagSemGelo(tagAtual),
    }));
  }
  function dec(id: string) {
    setCart((c) => {
      const cur = c[id]; if (!cur) return c;
      if (cur.qtd <= 1) { const { [id]: _, ...rest } = c; return rest; }
      return { ...c, [id]: { ...cur, qtd: cur.qtd - 1 } };
    });
  }
  function setQtd(id: string, q: number) {
    setCart((c) => {
      const cur = c[id]; if (!cur) return c;
      if (q <= 0) { const { [id]: _, ...rest } = c; return rest; }
      return { ...c, [id]: { ...cur, qtd: q } };
    });
  }

  function escolherFormaPagamento(value: string) {
    setFormaPagto(value);
    if (value !== "dinheiro") setTrocoPara("");
  }

  // Envia o pedido pelo servidor: pelo link (visitante) ou do usuário logado (cliente ou equipe).
  // taxaConfirmada: reenvio do diálogo "A taxa de entrega mudou" (D2), com a taxa nova do servidor.
  async function enviarPedidoAutenticado(endereco: EnderecoEntrega, convidadoForcado?: Convidado | null, taxaConfirmada?: number) {
    const conv = convidadoForcado ?? convidado;
    const disponibilidade = await conferirDisponibilidade();
    if (!podeReceberEntregas(disponibilidade.data === true)) throw new Error(MENSAGEM_ENTREGAS_PAUSADAS);
    if (Object.keys(cart).length === 0) throw new Error("Seu carrinho está vazio.");
    if (!formaPagto) throw new Error("Selecione a forma de pagamento.");
    const troco = formaPagto === "dinheiro" ? Number(trocoPara.replace(",", ".")) || 0 : 0;
    if (formaPagto === "dinheiro" && trocoPara === "") throw new Error("Informe o valor para troco (pode ser R$ 0,00).");

    if (conv && depositoAtual?.slug) {
      // R24/R27: o servidor calcula a taxa sobre o endereço completo. O navegador manda a taxa
      // que mostrou (a confirmada pelo servidor, se houver, ou a estimativa); sem estimativa,
      // o servidor decide e devolve a taxa para o cliente conferir.
      const chave = chaveTaxaConvidado(endereco);
      let esperada: number | null = taxaConfirmada ?? taxasServidor[chave] ?? null;
      if (esperada === null) {
        const distanciaC = (usaFaixas || distanciaMaximaKm > 0) && enderecoDeposito
          ? await calcularDistanciaKm(enderecoDeposito, endereco) : null;
        const avalC = avaliarTaxaEntrega(distanciaC, faixasEntrega, taxaEntrega, distanciaMaximaKm);
        // Endereço novo (completo): "fora" do navegador vale. O salvo só tem rua e bairro aqui.
        if (avalC.status === "fora" && !endereco.enderecoId) { setForaAreaOpen(true); throw new ForaDaAreaError(); }
        esperada = avalC.status === "disponivel" ? avalC.taxa : null;
      }
      const res = await enviarConvidado({ data: {
        slug: depositoAtual.slug, celular: conv.celular,
        // Endereço salvo vai só pelo identificador; o novo vai completo.
        ...(endereco.enderecoId ? { enderecoId: endereco.enderecoId } : { endereco: {
          cep: endereco.cep, logradouro: endereco.logradouro, numero: endereco.numero,
          complemento: endereco.complemento, bairro: endereco.bairro, cidade: endereco.cidade,
          uf: endereco.uf, ponto_referencia: endereco.ponto_referencia,
        } }),
        itens: itensParaPedido(cart),
        taxa_esperada: esperada,
        forma_pagamento: formaPagto as "dinheiro" | "pix" | "debito" | "credito",
        troco_para: troco,
      } });
      if (!res.ok && "precoMudou" in res) throw erroDePrecoMudou(res);
      if (!res.ok) {
        setTaxasServidor((prev) => ({ ...prev, [chave]: res.taxa_entrega }));
        throw new TaxaMudouError(res.mensagem, { anterior: esperada, nova: res.taxa_entrega, total: res.total });
      }
      return { taxa_entrega: res.taxa_entrega, total: res.total };
    }

    // Logado (cliente, ou funcionário pedindo para si): o servidor confere loja, permissão,
    // preços e calcula a taxa sobre o endereço completo (R24/R27). O navegador manda a taxa que
    // mostrou (a confirmada pelo servidor, se houver, ou a estimativa).
    const { data: { user: uNow } } = await supabase.auth.getUser();
    if (!uNow) throw new Error("Sessão não encontrada.");
    if (!depositoAtual?.id) throw new Error("Selecione o estabelecimento.");
    const chave = chaveTaxaConvidado(endereco);
    let esperada: number | null = taxaConfirmada ?? taxasServidor[chave] ?? null;
    if (esperada === null) {
      const distancia = (usaFaixas || distanciaMaximaKm > 0) && enderecoDeposito
        ? await calcularDistanciaKm(enderecoDeposito, endereco) : null;
      const avaliacao = avaliarTaxaEntrega(distancia, faixasEntrega, taxaEntrega, distanciaMaximaKm);
      if (avaliacao.status === "fora") {
        setForaAreaOpen(true);
        throw new ForaDaAreaError();
      }
      esperada = avaliacao.status === "disponivel" ? avaliacao.taxa : null;
    }
    const res = await enviarCliente({ data: {
      depositoId: depositoAtual.id,
      // Endereço salvo vai pelo identificador (o servidor lê o completo); o novo vai completo.
      ...(endereco.principal ? { enderecoId: "principal" } : endereco.id ? { enderecoId: endereco.id } : { endereco: {
        cep: endereco.cep, logradouro: endereco.logradouro, numero: endereco.numero,
        complemento: endereco.complemento, bairro: endereco.bairro, cidade: endereco.cidade,
        uf: endereco.uf, ponto_referencia: endereco.ponto_referencia,
      } }),
      ...(!endereco.principal && !endereco.id && endereco.salvar ? { salvarEndereco: { rotulo: endereco.rotulo ?? null } } : {}),
      itens: itensParaPedido(cart),
      formaPagamento: formaPagto as "dinheiro" | "pix" | "debito" | "credito",
      trocoPara: troco,
      taxaEsperada: esperada,
    } });
    if (!res.ok && "precoMudou" in res) throw erroDePrecoMudou(res);
    if (!res.ok) {
      setTaxasServidor((prev) => ({ ...prev, [chave]: res.taxa_entrega }));
      throw new TaxaMudouError(res.mensagem, { anterior: esperada, nova: res.taxa_entrega, total: res.total });
    }
    return { taxa_entrega: res.taxa_entrega, total: res.total };
  }

  // "O preço mudou": a linha recusada recebe o preço do banco; o diálogo mostra antigo → novo.
  function erroDePrecoMudou(res: { mensagem: string; indice: number; preco: number; modo: ModoPrecoCarrinho }) {
    // `cart` aqui é o carrinho enviado (o índice do servidor é dele): só o texto do aviso sai dele.
    const enviado = cart;
    const troca = atualizarPrecoDoItemDoPedido(enviado, res.indice, res.preco, res.modo);
    if (!troca) return new Error(res.mensagem);
    // Forma com função: aplica no carrinho de agora, sem sobrescrever o que mudou durante a requisição.
    setCart((atual) => precoMudouNoCarrinhoAtual(atual, enviado, res.indice, res.preco, res.modo));
    return new PrecoMudouError(res.mensagem, { descricao: troca.descricao, anterior: troca.anterior, nova: res.preco });
  }

  // Trava contra envio duplo; "Confirmar e enviar" a solta sem o atraso do envio anterior.
  const travaEnvioRef = useRef(criarTravaDeEnvio());
  const [pedidoEnviadoOpen, setPedidoEnviadoOpen] = useState(false);
  // "Meus pedidos" mostra a loja ativa do perfil: ao fechar o aviso, a loja do pedido passa a
  // ser a ativa (o cliente pode ter pedido pelo link de outra loja), senão a tela abriria a anterior.
  async function fecharPedidoEnviado() {
    setPedidoEnviadoOpen(false);
    if (!user) return;
    const lojaDoPedido = depositoAtual?.id as string | undefined;
    if (lojaDoPedido && lojaDoPedido !== lojaAtiva.depositoId) {
      await qc.refetchQueries({ queryKey: ["meus_depositos", user.id] });
      await lojaAtiva.trocar(lojaDoPedido);
    }
    navigate({ to: "/portal/pedidos" });
  }
  const enviarMut = useMutation({
    mutationFn: async ({ endereco, convidado: convForcado, taxaConfirmada }: { endereco: EnderecoEntrega; convidado?: Convidado | null; taxaConfirmada?: number }) => {
      if (!travaEnvioRef.current.tentar()) throw new Error("Já enviando...");
      try {
        return await enviarPedidoAutenticado(endereco, convForcado, taxaConfirmada);
      } finally {
        travaEnvioRef.current.soltarDepois();
      }
    },
    onSuccess: (resumo) => {
      setPedidoEnviadoResumo(resumo ?? null);
      // R31: o servidor tornou a loja do pedido a loja ativa; a tela acompanha.
      if (user && depositoAtual?.id) setDepositoSelecionado(depositoAtual.id);
      void qc.invalidateQueries({ queryKey: ["portal-solicitante"] });
      void qc.invalidateQueries({ queryKey: ["meus-pedidos-app"] });
      void qc.invalidateQueries({ queryKey: ["meus-pedidos"] });
      toast.success("Pedido enviado!");
      setCart({});
      setFormaPagto("");
      setTrocoPara("");
      setTagAtual(null);
      setAddrOpen(false);
      setIdentOpen(false);
      // Mostra a taxa e o total gravados; logado, ao fechar vai para "Meus pedidos".
      setView({ kind: "categorias" });
      setPedidoEnviadoOpen(true);
    },

    onError: (err: any, variaveis) => {
      if (err instanceof ForaDaAreaError) return; // dialog already shown
      // D2: taxa diferente da vista → diálogo de confirmação, não toast.
      if (err instanceof TaxaMudouError) {
        setTaxaMudou({ ...err.taxa, endereco: variaveis.endereco, convidado: variaveis.convidado });
        return;
      }
      if (err instanceof PrecoMudouError) {
        setPrecoMudou({ ...err.preco, endereco: variaveis.endereco, convidado: variaveis.convidado });
        return;
      }
      // Endereço salvo recusado pelo servidor por estar fora da área: o mesmo diálogo do navegador.
      if (err?.message === MSG_FORA_DA_AREA) { setForaAreaOpen(true); return; }
      toast.error(err?.message ?? "Erro ao enviar o pedido");
    },

  });

  // D2: "Confirmar e enviar" reenvia com taxa_esperada = a taxa nova do servidor.
  function confirmarTaxaNova() {
    if (!taxaMudou) return;
    const { endereco, convidado: conv, nova } = taxaMudou;
    setTaxaMudou(null);
    travaEnvioRef.current.soltarAgora();
    enviarMut.mutate({ endereco, convidado: conv, taxaConfirmada: nova });
  }
  const dialogoTaxa = taxaMudou ? dialogoTaxaMudou(taxaMudou, fmt) : null;
  // "Confirmar e enviar" do preço novo: o carrinho já tem o preço do banco.
  function confirmarPrecoNovo() {
    if (!precoMudou) return;
    const { endereco, convidado: conv } = precoMudou;
    setPrecoMudou(null);
    travaEnvioRef.current.soltarAgora();
    enviarMut.mutate({ endereco, convidado: conv });
  }

  // Valida entradas de pagamento antes de abrir a identificação
  function validarAntesDeEnviar(): boolean {
    if (totalItens === 0) { toast.error("Seu carrinho está vazio."); return false; }
    if (!formaPagto) { toast.error("Selecione a forma de pagamento."); return false; }
    if (formaPagto === "dinheiro" && trocoPara === "") {
      toast.error("Informe o valor para troco (pode ser R$ 0,00)."); return false;
    }
    return true;
  }

  function abrirConfirmacaoEndereco() {
    setAddrStep("select");
    setNovoEnd({ ...emptyEndereco, ponto_referencia: "", rotulo: "" });
    setAddrOpen(true);
  }

  const [buscandoLocal, setBuscandoLocal] = useState(false);

  async function usarLocalAtual() {
    setBuscandoLocal(true);
    try {
      const coord = await obterLocalizacaoAtual();
      if (!coord) {
        toast.error("Não foi possível obter sua localização. Permita o acesso à localização no navegador.");
        return;
      }
      const end = await reverseGeocode(coord);
      if (!end) {
        toast.error("Não foi possível identificar o endereço da sua localização.");
        return;
      }
      setNovoEnd((prev) => ({
        ...prev,
        cep: end.cep ? formatCEP(end.cep) : prev.cep,
        logradouro: end.logradouro || prev.logradouro,
        bairro: end.bairro || prev.bairro,
        cidade: end.cidade || prev.cidade,
        uf: end.uf || prev.uf,
      }));
      setAddrStep("novo");
      toast.success("Endereço encontrado. Confira e complete os dados.");
    } finally {
      setBuscandoLocal(false);
    }
  }



  async function onNovoCepBlur() {
    const digits = onlyDigits(novoEnd.cep);
    if (digits.length !== 8) return;
    setNovoCepLoading(true);
    const r = await buscarCEP(novoEnd.cep);
    setNovoCepLoading(false);
    if (!r) { toast.error("CEP não encontrado"); return; }
    setNovoEnd((prev) => ({
      ...prev, logradouro: r.logradouro, bairro: r.bairro, cidade: r.cidade, uf: r.uf,
    }));
  }

  // Endereço novo já conferido pelo servidor (taxa mudou): o cartão mostra a taxa dele, não a estimativa.
  const taxaNovoEndereco: number | undefined = taxasServidor[chaveTaxaConvidado({
    cep: onlyDigits(novoEnd.cep), logradouro: novoEnd.logradouro, numero: novoEnd.numero,
    bairro: novoEnd.bairro, cidade: novoEnd.cidade, uf: novoEnd.uf,
  })];

  async function salvarNovoEnderecoEEnviar() {
    const req = (v: string) => v && v.trim().length > 0;
    if (!req(novoEnd.cep) || !req(novoEnd.logradouro) || !req(novoEnd.numero) ||
        !req(novoEnd.bairro) || !req(novoEnd.cidade) || !req(novoEnd.uf) ||
        !req(novoEnd.ponto_referencia)) {
      toast.error("Preencha todos os campos do endereço, incluindo o ponto de referência.");
      return;
    }
    // Endereço novo vai completo. Cliente logado: o servidor o salva na lista dele depois do
    // pedido (na loja do pedido). Quem não é cliente (ex.: entregador) só envia, sem salvar.
    enviarMut.mutate({ endereco: {
      rotulo: novoEnd.rotulo || null, salvar: !!user && solicitanteOk?.tipo === "cliente",
      cep: onlyDigits(novoEnd.cep), logradouro: novoEnd.logradouro, numero: novoEnd.numero,
      complemento: novoEnd.complemento || null, bairro: novoEnd.bairro,
      cidade: novoEnd.cidade, uf: novoEnd.uf, ponto_referencia: novoEnd.ponto_referencia,
    } });
  }

  // Pedido pelo link: o telefone é informado ao abrir o carrinho, antes da forma de pagamento.
  const linkSemTelefone = !user && !!depositoAtual?.slug && !convidado;

  function abrirIdentificacao() {
    setIdentStep("phone");
    setIdentTelefone("");
    setIdentSenha("");
    setIdentEmail("");
    setIdentToken("");
    setCad({ ...emptyCadastro });
    setIdentOpen(true);
  }

  function abrirCarrinho() {
    setView({ kind: "carrinho" });
    if (linkSemTelefone) abrirIdentificacao();
  }

  const carrinhoInicialAberto = useRef<string | null>(null);
  useEffect(() => {
    if (!abrirCarrinhoInicial || loadingPub || authLoading || !depositoAtual || cartState.key !== cartKey || carrinhoInicialAberto.current === cartKey) return;
    carrinhoInicialAberto.current = cartKey;
    abrirCarrinho();
    // A entrada pelo cardápio abre a identificação apenas uma vez por estabelecimento.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abrirCarrinhoInicial, loadingPub, authLoading, depositoAtual?.id, cartState.key, cartKey]);

  function onClickFazerPedido() {
    if (!validarAntesDeEnviar()) return;
    if (!user && !convidado) { abrirIdentificacao(); return; }
    abrirConfirmacaoEndereco();
  }

  async function onSubmitTelefone() {
    const digits = onlyDigits(identTelefone);
    if (digits.length < 10 || digits.length > 11) {
      toast.error("Informe um celular válido (DDD + número).");
      return;
    }
    setIdentLoading(true);
    if (depositoAtual?.slug) {
      try {
        const res = await identificarCelular({ data: { slug: depositoAtual.slug, celular: digits } });
        if (!res.encontrado) {
          setCad({ ...emptyCadastro, telefone: digits, whatsapp: digits });
          setIdentStep("cadastro");
          return;
        }
        escolherConvidado({ celular: digits, nome: res.nome, enderecos: res.enderecos });
      } catch (err: any) {
        toast.error(err?.message ?? "Não foi possível verificar o celular.");
      } finally {
        setIdentLoading(false);
      }
      return;
    }
    try {
      const res = await resolver({ data: { identificador: digits } });
      if (res.candidatos.length > 1) {
        // O mesmo celular pertence a mais de um cadastro: o cliente escolhe o seu.
        setIdentCandidatos(res.candidatos);
        setIdentStep("escolher");
        return;
      }
      setIdentEmail("");
      setIdentToken(res.candidatos[0].token);
      setIdentStep("login");
    } catch (err: any) {
      if (String(err?.message ?? "").includes("não encontrado")) {
        setCad({ ...emptyCadastro, telefone: digits, whatsapp: digits });
        setIdentStep("cadastro");
      } else {
        toast.error(err?.message ?? "Não foi possível verificar seu cadastro. Tente novamente.");
      }
    } finally {
      setIdentLoading(false);
    }
  }

  // pode_pedir_app é conferido pelo servidor no envio (a busca não devolve o cadastro).
  function escolherConvidado(conv: Convidado) {
    setConvidado(conv);
    setIdentOpen(false);
    // Telefone confirmado: segue no carrinho para escolher a forma de pagamento.
    if (view.kind !== "carrinho") setView({ kind: "carrinho" });
  }

  async function onSubmitLogin() {
    if (!identSenha) { toast.error("Informe sua senha."); return; }
    setIdentLoading(true);
    try {
      limparDepositoSelecionado();
      if (identToken) {
        // Escolha da busca: o login termina no servidor e só a sessão volta.
        const sessao = await entrarServidor({ data: { token: identToken, senha: identSenha } });
        const { error } = await supabase.auth.setSession(sessao);
        if (error) { toast.error("Não foi possível entrar."); return; }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: identEmail, password: identSenha });
        if (error) { toast.error("Senha incorreta."); return; }
      }
      toast.success("Bem-vindo!");
      setIdentOpen(false);
      navigate({ to: "/selecionar-deposito", replace: true });
    } catch (err: any) {
      toast.error(err?.message ?? "Não foi possível entrar.");
    } finally {
      setIdentLoading(false);
    }
  }

  async function onSubmitCadastro() {
    if (telefoneCadastro.bloqueado) return toast.error(telefoneCadastro.mensagem);
    if (!cad.nome.trim()) return toast.error("Informe seu nome");
    if (cad.cpf && !isValidCPF(cad.cpf)) return toast.error("CPF inválido");
    if (!cad.cpf && onlyDigits(cad.telefone).length < 10 && onlyDigits(cad.whatsapp).length < 10) {
      return toast.error("Informe um celular (DDD + número) para o seu acesso.");
    }
    const erroSenha = erroSenhaCadastro(cad.senha, cad.confirmarSenha);
    if (erroSenha) return toast.error(erroSenha);
    setIdentLoading(true);
    try {
      const res: any = await cadastrar({
        data: {
          nome: cad.nome,
          senha: cad.senha,
          cpf: onlyDigits(cad.cpf) || undefined,
          telefone: onlyDigits(cad.telefone) || undefined,
          whatsapp: onlyDigits(cad.whatsapp) || undefined,
          
          cep: onlyDigits(cad.cep) || undefined,
          logradouro: cad.logradouro || undefined,
          numero: cad.numero || undefined,
          complemento: cad.complemento || undefined,
          bairro: cad.bairro || undefined,
          cidade: cad.cidade || undefined,
          uf: cad.uf || undefined,
          ponto_referencia: cad.ponto_referencia || undefined,
          deposito_slug: depositoAtual?.slug ?? undefined,
        },
      });
      // Pedido pelo link: o cadastro acontece antes da forma de pagamento;
      // após cadastrar, o cliente volta ao carrinho para escolhê-la e confirmar o endereço.
      if (depositoAtual?.slug) {
        const celular = onlyDigits(cad.telefone).length >= 10 ? onlyDigits(cad.telefone) : onlyDigits(cad.whatsapp);
        const ident = await identificarCelular({ data: { slug: depositoAtual.slug, celular } });
        if (!ident.encontrado) throw new Error("Cadastro feito, mas não foi possível localizar. Tente novamente.");
        setCad({ ...cad, senha: "", confirmarSenha: "" });
        setConvidado({ celular, nome: ident.nome, enderecos: ident.enderecos });
        toast.success("Cadastro realizado!");
        setIdentOpen(false);
        if (view.kind !== "carrinho") setView({ kind: "carrinho" });
        return;
      }
      // Login automático somente para a conta criada neste cadastro.
      const email = res?.identificador
        ? emailDeIdentificador(res.identificador, res.tipo)
        : emailDeIdentificador(onlyDigits(cad.cpf) || onlyDigits(cad.telefone) || onlyDigits(cad.whatsapp), cad.cpf ? "cpf" : "telefone");
      if (res?.novaConta === false) {
        toast.success("Cadastro realizado! Entre com sua senha atual.");
        setIdentStep("login");
        setIdentToken("");
        setIdentEmail(email);
        setCad({ ...cad, senha: "", confirmarSenha: "" });
        return;
      }
      const { error } = await supabase.auth.signInWithPassword({ email, password: cad.senha });
      if (error) {
        toast.error("Cadastro feito, mas não foi possível entrar automaticamente. Faça login com seu CPF ou celular e a senha escolhida.");
        return;
      }
      toast.success("Cadastro realizado!");
      setIdentOpen(false);
      abrirConfirmacaoEndereco();
    } catch (err: any) {
      toast.error(err?.message ?? "Não foi possível concluir o cadastro.");
    } finally {
      setIdentLoading(false);
    }
  }

  useEffect(() => {
    // se cliente autenticado sem permissão, informar (fluxo original)
  }, []);

  if (!authLoading && user && bloqueio) {
    return (
      <div className="max-w-2xl mx-auto p-4 space-y-3">
        <Link to="/portal"><Button variant="outline" className="w-full"><ArrowLeft className="h-4 w-4 mr-2" /> Voltar</Button></Link>
        <Card><CardContent className="p-6 text-center text-sm text-muted-foreground space-y-3">
          <p>{bloqueio.mensagem}</p>
          {bloqueio.tipo === "falha" && (
            <Button
              variant="outline"
              onClick={() => { void (sincronizacao.isError ? sincronizacao.refetch() : solicitanteQuery.refetch()); }}
              disabled={sincronizacao.isFetching || solicitanteQuery.isFetching}
            >
              Tentar novamente
            </Button>
          )}
        </CardContent></Card>
      </div>
    );
  }

  const catNome = (id: string) => categorias.find((c) => c.id === id)?.nome ?? "";
  const subNome = (id: string) => subcategorias.find((s) => s.id === id)?.nome ?? "";

  // Linha do produto (estilo depósito do Bloco 4). Sem escolhas: + e − mexem na linha simples. Com
  // grupo ou embalagem: o + abre a folha de escolhas, e o preço é "a partir de" quando sabores ou
  // opções com preço o mudam; o selo conta as unidades do produto em todas as linhas do carrinho.
  function cartaoProduto(p: Prod) {
    const comEscolhas = temEscolhas(opcoes, p.id);
    const linhaId = linhaSimplesDe(p);
    const varia = comEscolhas && precoVariaComEscolhas(opcoes, p.id);
    const preco = varia ? precoAPartirDe(opcoes, { id: p.id, preco_venda: precoDe(p) }) : precoDe(p);
    return (
      <LinhaProdutoDeposito
        key={p.id}
        nome={p.descricao}
        detalhes={p.detalhes ?? null}
        preco={preco}
        unidade={p.unidade}
        imagem={p.imagem_url ?? null}
        quantidade={comEscolhas ? 0 : cart[linhaId]?.qtd ?? 0}
        onMais={() => add(p)}
        onMenos={() => dec(linhaId)}
        onDigitar={(n) => setQtd(linhaId, n)}
        escolher={comEscolhas ? { aPartirDe: varia, noCarrinho: quantidadeDoProdutoNoCarrinho(cart, p.id) } : undefined}
      />
    );
  }

  const enderecoValue: EnderecoData = {
    cep: cad.cep, logradouro: cad.logradouro, numero: cad.numero,
    complemento: cad.complemento, bairro: cad.bairro, cidade: cad.cidade, uf: cad.uf,
  };

  // Sem os produtos e as opções (catalogo_opcoes), nenhum produto pode ser escolhido: erro e "Tentar de novo".
  if (erroPub && !dadosPublicos) {
    return (
      <div className="min-h-screen bg-background">
        <main className="max-w-2xl mx-auto p-4 space-y-3 text-center" role="alert">
          <p className="mt-8 text-sm">Não foi possível carregar os produtos.</p>
          <Button className="min-h-11" onClick={() => void recarregarPub()}>Tentar de novo</Button>
        </main>
      </div>
    );
  }

  if (!loadingPub && !depositoAtual && !depositoAlvo && depositosDisponiveis.length !== 1) {
    return (
      <div className="min-h-screen bg-background">
        <main className="max-w-2xl mx-auto p-4 space-y-3">
          {user && <AtivarAvisosPush />}
          <h1 className="text-xl font-bold text-center mt-4">Escolha o estabelecimento</h1>
          <p className="text-sm text-muted-foreground text-center">
            Selecione onde você deseja fazer o seu pedido.
          </p>
          {carregandoDist && (
            <p className="text-xs text-muted-foreground text-center">Calculando distâncias...</p>
          )}
          {usouGeolocalizacao && (
            <p className="text-xs text-muted-foreground text-center">
              Distâncias calculadas a partir da sua localização atual.
            </p>
          )}
          <div className="grid grid-cols-1 gap-3 pt-2">
            {depositosDisponiveis.map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => escolherDeposito(d.slug)}
                className="flex items-center gap-3 rounded-lg border bg-card p-3 text-left hover:border-primary transition-colors"
              >
                {d.logo_url ? (
                  <img
                    src={d.logo_url}
                    alt={`Logomarca do estabelecimento ${d.nome}`}
                    className="h-14 w-14 rounded object-contain bg-white border shrink-0"
                    loading="lazy"
                  />
                ) : (
                  <div className="h-14 w-14 rounded border bg-muted shrink-0" />
                )}
                <span className="min-w-0">
                  <span className="block font-bold text-base truncate">{d.nome}</span>
                  <span className="block text-xs text-muted-foreground">
                    {typeof distancias[d.id] === "number"
                      ? `A ${formatarKm(distancias[d.id] as number)} de você`
                      : distancias[d.id] === null
                        ? "Distância indisponível"
                        : "Calculando distância..."}
                  </span>
                </span>
              </button>
            ))}
            {depositosDisponiveis.length === 0 && (
              <p className="text-sm text-center text-muted-foreground">
                {user
                  ? "Você ainda não está cadastrado em nenhum estabelecimento."
                  : "Nenhum estabelecimento disponível no momento."}
              </p>
            )}
          </div>


        </main>
      </div>
    );
  }

  if (!depositoAtual) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <p className="text-sm text-muted-foreground">Carregando...</p>
      </div>
    );
  }

  if (disponivel !== true) {
    return <div className="min-h-screen bg-background"><main className="max-w-2xl mx-auto p-4 space-y-4">
      {user && <AtivarAvisosPush />}
      <h1 className="text-xl font-bold">{depositoAtual.nome}</h1>
      <AvisoEntregas
        depositoId={depositoAtual.id}
        disponivel={disponivel}
        onOk={user ? () => navigate({ to: "/portal", replace: true }) : undefined}
      />
      {disponivel === undefined && <p className="text-sm text-muted-foreground">Consultando disponibilidade das entregas...</p>}
      {user && <Button asChild variant="outline"><Link to="/portal">Voltar ao início</Link></Button>}
    </main></div>;
  }


  const barra = resumoBarraCarrinho({ itens: totalItens, subtotal, taxa: taxaExibida, fora: !!taxaAtual?.fora });
  const tituloBloco = "m-0 pt-1 text-[26px] uppercase leading-none [font-family:'Barlow_Condensed','Arial_Narrow',sans-serif] [font-weight:800]";
  const tituloCategoria = "m-0 text-[30px] uppercase leading-[.95] [font-family:'Barlow_Condensed','Arial_Narrow',sans-serif] [font-weight:800]";
  const contarItens = (catId: string, subId?: string) => {
    const n = produtosDaTag.filter((p) => p.categoria_id === catId && (subId === undefined || p.subcategoria_id === subId)).length;
    return n + (n === 1 ? " item" : " itens");
  };

  return (
    <div className="min-h-screen bg-background">
      <CorDaLoja cor={depositoAtual.cor_destaque} estilo="deposito" />
      <main className="max-w-2xl mx-auto p-4 pb-[calc(96px+env(safe-area-inset-bottom))] space-y-3">
        {user && <AtivarAvisosPush />}
        {user ? (
          <Link to="/portal" className="inline-flex min-h-11 items-center text-sm font-semibold text-muted-foreground"><ArrowLeft className="h-4 w-4 mr-1.5" /> Voltar ao início</Link>
        ) : null}

        <div className={user ? "-mx-4" : "-mx-4 -mt-4"}>
          <CabecalhoLoja
            estilo="deposito"
            nome={depositoAtual.nome}
            logo={depositoAtual.logo_url ?? null}
            slogan={depositoAtual.slogan ?? null}
            fatos={fatosDaLoja({ disponivel, taxaPadrao: Number((dadosPublicos as any)?.taxaEntrega ?? 0), faixas: (dadosPublicos as any)?.faixasEntrega ?? [] })}
            acao={catalogoAberto && tagAtual ? (
              <button
                type="button"
                className="inline-flex min-h-10 max-w-full items-center rounded-full border-[1.5px] border-[var(--loja-linha)] px-3.5 text-sm font-semibold text-[var(--loja-tinta)]"
                onClick={() => { setTagAtual(null); setView({ kind: "categorias" }); }}
              >
                <span className="min-w-0 truncate">{tagAtual.nome}</span><span className="shrink-0 whitespace-pre"> · trocar</span>
              </button>
            ) : undefined}
          />
        </div>

        {tagAtual === null && !semTags && view.kind !== "carrinho" ? (
          <>
            <h2 className={tituloBloco}>O que você deseja pedir?</h2>
            <BlocosOpcao
              itens={tagsBotoes.map((t) => ({ id: t.id, nome: t.nome }))}
              onEscolher={(id) => { const t = tagsBotoes.find((x) => x.id === id); if (t) abrirTag(t); }}
            />
            {tagsBotoes.length === 0 && !loadingPub && <p className="text-sm text-muted-foreground text-center">Nenhuma tag disponível.</p>}
          </>
        ) : (
        <>


        {loadingPub && <p className="text-sm text-muted-foreground">Carregando...</p>}
        {erroPub && (
          <div className="flex flex-wrap items-center gap-2 text-sm text-destructive" role="alert">
            <span>Os produtos não carregaram.</span>
            <Button size="sm" variant="outline" className="min-h-11" onClick={() => void recarregarPub()}>Tentar de novo</Button>
          </div>
        )}

        {view.kind === "categorias" && (
          <>
            <h2 className={tituloBloco}>Escolha uma categoria</h2>
            {catsComProdutos.length === 0 && !loadingPub && (
              <p className="text-sm text-muted-foreground">Nenhum produto disponível.</p>
            )}
            <BlocosOpcao
              itens={catsComProdutos.map((c) => ({ id: c.id, nome: c.nome, detalhe: contarItens(c.id) }))}
              onEscolher={abrirCategoria}
            />
          </>
        )}

        {view.kind === "subcategorias" && (() => {
          const subs = subsDaCategoria(view.categoriaId);
          const sem = produtosSemSub(view.categoriaId);
          return (
            <>
              <ChipsCategorias
                itens={catsComProdutos}
                ativa={view.categoriaId}
                onEscolher={abrirCategoria}
                voltar={{ rotulo: "Voltar", onClick: () => (umaCategoriaSo ? voltarParaTags() : setView({ kind: "categorias" })) }}
              />
              <h2 className={tituloCategoria}>{catNome(view.categoriaId)}</h2>
              <p className="text-sm text-muted-foreground">Escolha uma subcategoria:</p>
              <BlocosOpcao
                itens={subs.map((s) => ({ id: s.id, nome: s.nome, detalhe: contarItens(view.categoriaId, s.id) }))}
                onEscolher={(id) => setView({ kind: "produtos", categoriaId: view.categoriaId, subcategoriaId: id })}
              />
              {sem.length > 0 && (
                <div className="mt-3">
                  {[...sem]
                    .sort((a, b) => a.descricao.localeCompare(b.descricao, "pt-BR"))
                    .map((p) => cartaoProduto(p))}
                </div>
              )}
            </>
          );
        })()}

        {view.kind === "produtos" && (() => {
          const list = produtosDaTag.filter((p) =>
            p.categoria_id === view.categoriaId &&
            (view.subcategoriaId === null ? !p.subcategoria_id : p.subcategoria_id === view.subcategoriaId),
          ).sort((a, b) => a.descricao.localeCompare(b.descricao, "pt-BR"));
          const temSub = subsDaCategoria(view.categoriaId).length > 0;
          return (
            <>
              <ChipsCategorias
                itens={catsComProdutos}
                ativa={view.categoriaId}
                onEscolher={abrirCategoria}
                voltar={{ rotulo: "Voltar", onClick: () => (umaCategoriaSo ? voltarParaTags() : temSub ? setView({ kind: "subcategorias", categoriaId: view.categoriaId }) : setView({ kind: "categorias" })) }}
              />
              <div className="flex items-end justify-between gap-3">
                <h2 className={tituloCategoria + " min-w-0 break-words"}>
                  {catNome(view.categoriaId)}
                  {view.subcategoriaId && <> <ChevronRight aria-hidden className="inline h-5 w-5 align-[2px]" /> {subNome(view.subcategoriaId)}</>}
                </h2>
                <span className="shrink-0 text-[13px] text-muted-foreground">{list.length} {list.length === 1 ? "item" : "itens"}</span>
              </div>
              {list.length === 0 && <p className="text-sm text-muted-foreground">Nenhum produto disponível.</p>}
              <div>
                {list.map((p) => cartaoProduto(p))}
              </div>
            </>
          );
        })()}

        {view.kind === "carrinho" && (
          <>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="ghost" className="whitespace-normal leading-tight" onClick={() => setView({ kind: "categorias" })}>
                <ArrowLeft className="h-4 w-4 mr-1" /> Continuar comprando
              </Button>
            </div>
            {Object.values(cart).length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-6">Seu carrinho está vazio.</p>
            ) : (
              <div className="space-y-2">
                {Object.values(cart).map((it) => (
                  <Card key={it.id}>
                    <CardContent className="p-3 flex items-center gap-2">
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-sm truncate">{it.descricao}</p>
                        {!!it.linhas?.length && (
                          <ul className="mt-0.5 text-xs text-muted-foreground">
                            {it.linhas.map((linha, i) => <li key={i} className="break-words">{linha}</li>)}
                          </ul>
                        )}
                        <p className="text-xs text-muted-foreground">
                          {fmt(it.preco)} × {it.qtd} {it.unidade} = <strong>{fmt(valorItemCarrinho({ ...it, adicionais: [] }))}</strong>
                        </p>
                        {it.adicionais?.map(adicional => <div key={adicional.id} className="mt-2 border-l-2 border-primary/40 pl-2 text-xs">
                          <p className="font-medium">+ {adicional.qtd} × {adicional.descricao} · {fmt(adicional.preco * adicional.qtd)}</p>
                          <p className="text-muted-foreground">Adicional de {it.descricao}</p>
                        </div>)}
                        {!!it.adicionais?.length && <p className="mt-2 text-xs font-semibold">Total com adicionais: {fmt(valorItemCarrinho(it))}</p>}
                      </div>
                      <div className="flex shrink-0 items-center">
                        <Contador
                          tamanho="mini"
                          rotulo={rotuloDoItemCarrinho(it)}
                          quantidade={it.qtd}
                          onMenos={() => dec(it.id)}
                          onMais={() => setCart((c) => ({ ...c, [it.id]: { ...it, qtd: it.qtd + 1 } }))}
                          onDigitar={(n) => setQtd(it.id, n)}
                        />
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
            <Card className="sticky bottom-0 border-primary/40">
              <CardContent className="p-3 space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">Subtotal</span>
                  <span>{fmt(subtotal)}</span>
                </div>
                <div className="flex items-center justify-between gap-3 text-sm" data-testid="taxa-entrega">
                  <span className="text-muted-foreground">Taxa de entrega</span>
                  <span className={taxaAtual?.fora ? "text-right font-semibold text-destructive" : "text-right"}>{textoTaxa}</span>
                </div>
                <div className="flex items-center justify-between border-t pt-2">
                  <span className="text-sm text-muted-foreground">Total do seu pedido</span>
                  <span className="text-lg font-bold">{taxaExibida !== null ? fmt(total) : "—"}</span>
                </div>
                <div className="border-t pt-2 space-y-2">
                  {linkSemTelefone ? (
                    <>
                      <p className="text-xs text-muted-foreground text-center">
                        Antes de escolher a forma de pagamento, informe seu celular para identificarmos você.
                      </p>
                      <Button className="w-full" onClick={abrirIdentificacao}>Informar meu celular</Button>
                    </>
                  ) : (
                    <>
                      <div>
                        <Label className="text-xs">Forma de pagamento *</Label>
                        <div className="mt-1 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Forma de pagamento">
                          {formasPagamento.map((forma) => (
                            <Button
                              key={forma.value}
                              type="button"
                              variant={formaPagto === forma.value ? "default" : "outline"}
                              className="h-11"
                              role="radio"
                              aria-checked={formaPagto === forma.value}
                              onClick={() => escolherFormaPagamento(forma.value)}
                            >
                              {forma.label}
                            </Button>
                          ))}
                        </div>
                      </div>
                      {formaPagto === "dinheiro" && (
                        <div>
                          <Label className="text-xs">Troco para * (informe R$ 0,00 se não precisar)</Label>
                          <CurrencyInput value={trocoPara} onChange={(v) => setTrocoPara(String(v))} />
                        </div>
                      )}
                    </>
                  )}
                </div>
                {!linkSemTelefone && (
                  <Button
                    className="w-full"
                    onClick={onClickFazerPedido}
                    disabled={
                      totalItens === 0 ||
                      enviarMut.isPending ||
                      !formaPagto ||
                      (formaPagto === "dinheiro" && trocoPara === "")
                    }
                  >
                    <Send className="h-4 w-4 mr-2" /> {enviarMut.isPending ? "Enviando..." : "Fazer o pedido"}
                  </Button>
                )}
              </CardContent>
            </Card>
          </>
        )}
        </>
        )}
      </main>
      <BarraCarrinho
        estilo="deposito"
        quantidade={barra.quantidade}
        valor={barra.valor}
        complemento={barra.complemento}
        visivel={totalItens > 0 && view.kind !== "carrinho" && !campoEmFoco}
        onAbrir={abrirCarrinho}
      />


      {/* Diálogo de identificação para clientes anônimos */}
      <Dialog open={identOpen} onOpenChange={(v) => !identLoading && setIdentOpen(v)}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          {identStep === "phone" && (
            <>
              <DialogHeader>
                <DialogTitle>Informe seu celular</DialogTitle>
              </DialogHeader>
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  Para enviar o pedido, precisamos identificar você. Informe seu celular (DDD + número).
                </p>
                <div className="space-y-2">
                  <Label>Celular *</Label>
                  <Input
                    inputMode="tel"
                    value={formatPhone(identTelefone)}
                    onChange={(e) => setIdentTelefone(e.target.value)}
                    placeholder="(00) 00000-0000"
                    autoFocus
                  />
                </div>
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setIdentOpen(false)} disabled={identLoading}>Cancelar</Button>
                <Button onClick={onSubmitTelefone} disabled={identLoading}>
                  {identLoading ? "Verificando..." : "Continuar"}
                </Button>
              </DialogFooter>
            </>
          )}

          {identStep === "escolher" && (
            <>
              <DialogHeader>
                <DialogTitle>Qual é o seu cadastro?</DialogTitle>
              </DialogHeader>
              <p className="text-sm text-muted-foreground">
                Este celular está cadastrado em mais de um nome. Escolha o seu para continuar.
              </p>
              <div className="space-y-2">
                {identCandidatos.map((c) => (
                  <Button
                    key={c.token}
                    type="button"
                    variant="outline"
                    className="w-full justify-between text-left"
                    disabled={identLoading}
                    onClick={() => {
                      setIdentEmail("");
                      setIdentToken(c.token);
                      setIdentStep("login");
                    }}
                  >
                    <span>
                      <span className="block font-semibold">{c.nome || "Cliente"}</span>
                      <span className="block text-xs text-muted-foreground">{c.loja}</span>
                    </span>
                  </Button>
                ))}
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setIdentStep("phone")} disabled={identLoading}>Voltar</Button>
              </DialogFooter>
            </>
          )}

          {identStep === "login" && (
            <>
              <DialogHeader>
                <DialogTitle>Entrar</DialogTitle>
              </DialogHeader>
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  Encontramos seu cadastro. Informe sua senha para enviar o pedido.
                </p>
                <div className="space-y-2">
                  <Label>Senha *</Label>
                  <PasswordInput
                    autoComplete="current-password"
                    value={identSenha}
                    onChange={(e) => setIdentSenha(e.target.value)}
                    autoFocus
                  />
                  <p className="text-xs text-muted-foreground">Use a senha escolhida no cadastro ou a senha provisória informada pelo estabelecimento.</p>
                </div>
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setIdentStep("phone")} disabled={identLoading}>Voltar</Button>
                <Button onClick={onSubmitLogin} disabled={identLoading}>
                  {identLoading ? "Enviando..." : "Entrar e enviar pedido"}
                </Button>
              </DialogFooter>
            </>
          )}

          {identStep === "cadastro" && (
            <>
              <DialogHeader>
                <DialogTitle>Novo cliente</DialogTitle>
              </DialogHeader>
              <div className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  Não encontramos seu celular. Complete seu cadastro para enviar o pedido.
                </p>
                <div className="grid grid-cols-12 gap-3">
                  <div className="col-span-12 md:col-span-7 space-y-2">
                    <Label>Nome completo *</Label>
                    <Input value={cad.nome} onChange={(e) => setCad({ ...cad, nome: e.target.value })} />
                  </div>
                  <div className="col-span-12 md:col-span-5 space-y-2">
                    <Label>CPF (opcional)</Label>
                    <DocumentoInput
                      kind="cpf"
                      value={cad.cpf}
                      onChange={(e) => setCad({ ...cad, cpf: formatCPF(e.target.value) })}
                      placeholder="000.000.000-00"
                    />
                  </div>
                  <div className="col-span-6 space-y-2">
                    <Label>Telefone</Label>
                    <Input aria-label="Telefone do cadastro" inputMode="tel" value={formatPhone(cad.telefone)} onChange={(e) => setCad({ ...cad, telefone: e.target.value })} />
                  </div>
                  <div className="col-span-6 space-y-2">
                    <Label>WhatsApp</Label>
                    <Input value={formatPhone(cad.whatsapp)} onChange={(e) => setCad({ ...cad, whatsapp: e.target.value })} />
                  </div>
                </div>
                {telefoneCadastro.mensagem && <p role="alert" className="text-sm text-destructive">{telefoneCadastro.mensagem}</p>}
                {telefoneCadastro.cadastrado && <Button variant="outline" onClick={() => { setIdentTelefone(cad.telefone); setIdentStep("phone"); }}>Utilizar cadastro existente</Button>}
                <div>
                  <h3 className="text-sm font-semibold mb-2">Endereço</h3>
                  <EnderecoFields value={enderecoValue} onChange={(v) => setCad({ ...cad, ...v })} />
                </div>
                <div className="space-y-2">
                  <Label>Ponto de Referência</Label>
                  <Textarea rows={2} value={cad.ponto_referencia}
                    onChange={(e) => setCad({ ...cad, ponto_referencia: e.target.value })}
                    placeholder="Ex: próximo à padaria, portão azul..." />
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label htmlFor="cad-senha">Senha (mínimo 6 caracteres)</Label>
                    <PasswordInput id="cad-senha" autoComplete="new-password" value={cad.senha} onChange={(e) => setCad({ ...cad, senha: e.target.value })} />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="cad-confirmar-senha">Confirmar senha</Label>
                    <PasswordInput id="cad-confirmar-senha" autoComplete="new-password" value={cad.confirmarSenha} onChange={(e) => setCad({ ...cad, confirmarSenha: e.target.value })} />
                  </div>
                </div>
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setIdentStep("phone")} disabled={identLoading}>Voltar</Button>
                <Button onClick={onSubmitCadastro} disabled={identLoading || telefoneCadastro.bloqueado}>
                  {identLoading ? "Enviando..." : "Cadastrar e enviar pedido"}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>


      {/* Confirmação de endereço de entrega */}
      <Dialog open={addrOpen} onOpenChange={(v) => !enviarMut.isPending && setAddrOpen(v)}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          {addrStep === "select" && (
            <>
              <DialogHeader>
                <DialogTitle>Confirmar endereço de entrega</DialogTitle>
              </DialogHeader>
              <div className="space-y-3">
                {enderecosDisponiveis.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    Você ainda não tem endereço cadastrado. Cadastre um novo endereço para receber seu pedido.
                  </p>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Confirme onde deseja receber o pedido:
                  </p>
                )}
                {enderecosDisponiveis.map((e, idx) => {
                  const key = e.id ?? `principal-${idx}`;
                  const aval = avaliacoes[key];
                  return <Card key={key}>
                    <CardContent className="p-3 space-y-2">
                      <div className="flex items-start gap-2">
                        <MapPin className="h-4 w-4 mt-0.5 text-primary shrink-0" />
                        <div className="flex-1 text-sm">
                          {e.rotulo && <p className="font-semibold">{e.rotulo}</p>}
                          {/* Endereço salvo do pedido pelo link: o navegador só tem o resumo (rua · bairro). */}
                          {!e.enderecoId && <>
                          <p>{e.logradouro}, {e.numero}{e.complemento ? ` — ${e.complemento}` : ""}</p>
                          <p className="text-muted-foreground">{e.bairro} — {e.cidade}/{e.uf}{e.cep ? ` — CEP ${formatCEP(e.cep)}` : ""}</p>
                          {e.ponto_referencia && <p className="text-xs text-muted-foreground">Ref: {e.ponto_referencia}</p>}
                          </>}
                        </div>
                      </div>
                      {!aval && <p className="text-xs text-muted-foreground">Calculando taxa de entrega...</p>}
                      {aval?.fora && !e.enderecoId && <p className="text-sm font-semibold text-destructive">Seu endereço está fora da área de entrega.</p>}
                      {(aval?.status === "indisponivel" || (aval?.fora && e.enderecoId)) && (e.enderecoId
                        ? <p className="text-sm text-muted-foreground">A taxa de entrega será confirmada ao enviar.</p>
                        : <p className="text-sm text-destructive">Não foi possível calcular a taxa. Confira o endereço.</p>)}
                      {aval?.status === "disponivel" && <p className="text-sm">Taxa de entrega: <strong>{fmt(aval.taxa)}</strong></p>}
                      <Button
                        className="w-full"
                        // Endereço salvo do pedido pelo link: o servidor decide a taxa (R27), a estimativa não bloqueia.
                        disabled={enviarMut.isPending || (!e.enderecoId && aval?.status !== "disponivel")}
                        onClick={() => enviarMut.mutate({ endereco: e })}
                      >
                        Confirmar endereço
                      </Button>
                    </CardContent>
                  </Card>;
                })}
                <Button
                  variant="outline"
                  className="w-full"
                  disabled={enviarMut.isPending}
                  onClick={() => setAddrStep("novo")}
                >
                  Entregar em outro endereço
                </Button>
                <Button
                  variant="secondary"
                  className="w-full"
                  disabled={enviarMut.isPending || buscandoLocal}
                  onClick={usarLocalAtual}
                >
                  <LocateFixed className="h-4 w-4 mr-2" />
                  {buscandoLocal ? "Buscando sua localização..." : "MEU LOCAL ATUAL"}
                </Button>
              </div>
              <DialogFooter>
                <Button variant="ghost" onClick={() => setAddrOpen(false)} disabled={enviarMut.isPending}>
                  Cancelar
                </Button>
              </DialogFooter>
            </>
          )}

          {addrStep === "novo" && (
            <>
              <DialogHeader>
                <DialogTitle>Novo endereço de entrega</DialogTitle>
              </DialogHeader>
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  Informe o CEP e complete os dados. Todos os campos são obrigatórios.
                </p>
                <div className="grid grid-cols-12 gap-3">
                  <div className="col-span-12 md:col-span-4 space-y-2">
                    <Label>CEP *</Label>
                    <Input
                      inputMode="numeric"
                      value={novoEnd.cep}
                      onChange={(e) => setNovoEnd({ ...novoEnd, cep: formatCEP(e.target.value) })}
                      onBlur={onNovoCepBlur}
                      placeholder="00000-000"
                      disabled={novoCepLoading}
                      autoFocus
                    />
                  </div>
                  <div className="col-span-12 md:col-span-8 space-y-2">
                    <Label>Rótulo (opcional)</Label>
                    <Input
                      value={novoEnd.rotulo}
                      onChange={(e) => setNovoEnd({ ...novoEnd, rotulo: e.target.value })}
                      placeholder="Ex.: casa da minha mãe"
                    />
                  </div>
                  <div className="col-span-12 space-y-2">
                    <Label>Logradouro *</Label>
                    <Input value={novoEnd.logradouro}
                      onChange={(e) => setNovoEnd({ ...novoEnd, logradouro: e.target.value })} />
                  </div>
                  <div className="col-span-6 md:col-span-3 space-y-2">
                    <Label>Número *</Label>
                    <Input value={novoEnd.numero}
                      onChange={(e) => setNovoEnd({ ...novoEnd, numero: e.target.value })} />
                  </div>
                  <div className="col-span-6 md:col-span-5 space-y-2">
                    <Label>Complemento</Label>
                    <Input value={novoEnd.complemento}
                      onChange={(e) => setNovoEnd({ ...novoEnd, complemento: e.target.value })} />
                  </div>
                  <div className="col-span-12 md:col-span-4 space-y-2">
                    <Label>Bairro *</Label>
                    <Input value={novoEnd.bairro}
                      onChange={(e) => setNovoEnd({ ...novoEnd, bairro: e.target.value })} />
                  </div>
                  <div className="col-span-8 md:col-span-4 space-y-2">
                    <Label>Cidade *</Label>
                    <Input value={novoEnd.cidade}
                      onChange={(e) => setNovoEnd({ ...novoEnd, cidade: e.target.value })} />
                  </div>
                  <div className="col-span-4 md:col-span-2 space-y-2">
                    <Label>UF *</Label>
                    <Input maxLength={2} value={novoEnd.uf}
                      onChange={(e) => setNovoEnd({ ...novoEnd, uf: e.target.value.toUpperCase() })} />
                  </div>
                  <div className="col-span-12 space-y-2">
                    <Label>Ponto de referência *</Label>
                    <Textarea rows={2} value={novoEnd.ponto_referencia}
                      onChange={(e) => setNovoEnd({ ...novoEnd, ponto_referencia: e.target.value })}
                      placeholder="Ex.: próximo à padaria, portão azul..." />
                  </div>
                </div>
              </div>
              {taxaNovoEndereco !== undefined && (
                <p className="text-sm">Taxa de entrega: <strong>{fmt(taxaNovoEndereco)}</strong></p>
              )}
              <DialogFooter>
                <Button variant="outline" onClick={() => setAddrStep("select")}
                  disabled={enviarMut.isPending}>
                  Voltar
                </Button>
                <Button onClick={salvarNovoEnderecoEEnviar}
                  disabled={enviarMut.isPending}>
                  {enviarMut.isPending ? "Enviando..." : "Salvar endereço e enviar pedido"}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={pedidoEnviadoOpen} onOpenChange={(aberto) => { if (!aberto) void fecharPedidoEnviado(); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Pedido enviado!</DialogTitle>
          </DialogHeader>
          <p className="text-sm">Seu pedido foi recebido.</p>
          {pedidoEnviadoResumo && (
            <p className="text-sm">
              Taxa de entrega: <strong>{fmt(pedidoEnviadoResumo.taxa_entrega)}</strong> · Total: <strong>{fmt(pedidoEnviadoResumo.total)}</strong>
            </p>
          )}
          <DialogFooter>
            <Button onClick={() => void fecharPedidoEnviado()}>OK</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {folha && (
        <EscolhasSheet
          produto={{ id: folha.produto.id, descricao: folha.produto.descricao, preco_venda: Number(folha.produto.preco_venda), preco_loja: Number(folha.produto.preco_loja) }}
          catalogo={opcoes}
          modo={folha.modo}
          aparencia="loja"
          observacaoMax={limiteDaObservacao(ehTagSemGelo(tagAtual))}
          onClose={() => setFolha(null)}
          onConfirmar={(r) => {
            const { produto, modo } = folha;
            setFolha(null);
            const embalagem = opcoes.embalagens.find((e) => e.id === r.embalagemId) ?? null;
            setCart((c) => incluirItemCarrinho(c, {
              produto_id: produto.id, descricao: produto.descricao, unidade: produto.unidade, preco: r.previa, modo_preco: modo,
              embalagem_id: r.embalagemId, escolhas: r.escolhas, observacao: r.observacao,
              linhas: linhasDasEscolhas(retratoDaPrevia(opcoes, produto.id, r.escolhas, embalagem), r.observacao),
              sem_gelo: ehTagSemGelo(tagAtual),
            }, r.quantidade));
            toast.success(`${produto.descricao} adicionado ao carrinho.`);
          }}
        />
      )}

      <AlertDialog open={!!precoMudou} onOpenChange={(aberto) => { if (!aberto) setPrecoMudou(null); }}>
        <AlertDialogContent className="max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>O preço mudou</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-1 text-sm">
                <p>{precoMudou?.descricao}: {fmt(precoMudou?.anterior ?? 0)} → <strong>{fmt(precoMudou?.nova ?? 0)}</strong></p>
                <p>O carrinho já está com o preço novo. Subtotal: <strong>{fmt(subtotal)}</strong></p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Voltar</AlertDialogCancel>
            <AlertDialogAction onClick={confirmarPrecoNovo} disabled={enviarMut.isPending}>Confirmar e enviar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!dialogoTaxa} onOpenChange={(aberto) => { if (!aberto) setTaxaMudou(null); }}>
        <AlertDialogContent className="max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>{dialogoTaxa?.titulo}</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-1 text-sm">
                <p>Taxa de entrega: {dialogoTaxa?.taxaAnterior} → <strong>{dialogoTaxa?.taxaNova}</strong></p>
                <p>Novo total: <strong>{dialogoTaxa?.total}</strong></p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{dialogoTaxa?.voltar}</AlertDialogCancel>
            <AlertDialogAction onClick={confirmarTaxaNova} disabled={enviarMut.isPending}>{dialogoTaxa?.confirmar}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={foraAreaOpen} onOpenChange={setForaAreaOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Fora da área de entrega</DialogTitle>
          </DialogHeader>
          <p className="text-sm">
            Agradecemos o seu pedido, mas ainda não estamos fazendo entregas na sua região.
          </p>
          <DialogFooter>
            <Button onClick={() => setForaAreaOpen(false)}>Ok</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>

  );
}
