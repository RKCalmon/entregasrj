import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  Smartphone,
  Share2,
  PlusSquare,
  MoreVertical,
  Monitor,
  ArrowLeft,
  ExternalLink,
  Apple,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import logoEntregas from "@/assets/logo-entregas-preta-fundo-transparente.png.asset.json";

export const Route = createFileRoute("/instalar")({
  head: () => ({
    meta: [
      { title: "Instale o sistema de Entregas no seu celular" },
      {
        name: "description",
        content:
          "Instruções para instalar o Entregas.net.br na tela inicial do seu celular ou computador.",
      },
      {
        property: "og:title",
        content: "Instale o sistema de Entregas no seu celular",
      },
      {
        property: "og:description",
        content:
          "Adicione o Entregas.net.br à tela inicial do seu iPhone, Android ou Windows e faça seus pedidos com um toque.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: "https://entregas.net.br/instalar" },
      {
        property: "og:image",
        content:
          "https://entregas.net.br/__l5e/assets-v1/c60b66ca-e738-4739-896f-0ff65b373c42/og-logo-entregas-novo.jpg",
      },
      { name: "twitter:card", content: "summary" },
      {
        name: "twitter:image",
        content:
          "https://entregas.net.br/__l5e/assets-v1/c60b66ca-e738-4739-896f-0ff65b373c42/og-logo-entregas-novo.jpg",
      },
    ],
    links: [{ rel: "canonical", href: "https://entregas.net.br/instalar" }],
  }),
  component: InstalarPage,
});

type Plataforma = "iphone" | "android" | "windows" | "outro";

function detectarPlataforma(): Plataforma {
  if (typeof navigator === "undefined") return "outro";
  const ua = navigator.userAgent || "";
  if (/iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) {
    return "iphone";
  }
  if (/Android/i.test(ua)) return "android";
  if (/Windows/i.test(ua)) return "windows";
  return "outro";
}

const nomesPlataforma: Record<Plataforma, string> = {
  iphone: "iPhone / iPad",
  android: "Android",
  windows: "Windows",
  outro: "Seu aparelho",
};

function InstalarPage() {
  const [detectado, setDetectado] = useState<Plataforma | null>(null);
  const [plataforma, setPlataforma] = useState<Plataforma>("outro");

  useEffect(() => {
    const d = detectarPlataforma();
    setDetectado(d);
    setPlataforma(d);
  }, []);

  return (
    <div className="min-h-screen bg-background px-4 py-8 flex flex-col items-center">
      <div className="w-full max-w-md flex flex-col gap-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <img
            src={logoEntregas.url}
            alt="Entregas.net.br"
            className="h-24 w-auto"
          />
          <h1 className="text-2xl font-bold text-foreground leading-snug">
            Instale o sistema de Entregas no seu celular
          </h1>
          {detectado && detectado !== "outro" && (
            <p className="text-sm text-muted-foreground">
              Detectamos que você está usando: <span className="font-semibold text-foreground">{nomesPlataforma[detectado]}</span>
            </p>
          )}
        </div>

        <div className="flex flex-col gap-3">
          <Button asChild size="lg" className="h-14 text-base font-bold">
            <a href="https://entregas.net.br/" target="_blank" rel="noreferrer">
              <ExternalLink className="h-5 w-5" />
              Abrir Entregas.net.br
            </a>
          </Button>
        </div>

        <Card>
          <CardContent className="pt-6 flex flex-col gap-5">
            {plataforma === "iphone" && <InstrucoesIphone />}
            {plataforma === "android" && <InstrucoesAndroid />}
            {plataforma === "windows" && <InstrucoesWindows />}
            {plataforma === "outro" && (
              <div className="flex flex-col gap-4">
                <p className="text-sm text-muted-foreground">
                  Escolha o tipo de aparelho para ver as instruções:
                </p>
                <div className="grid grid-cols-1 gap-2">
                  <Button variant="secondary" size="lg" onClick={() => setPlataforma("iphone")}>
                    <Apple className="h-5 w-5" /> iPhone / iPad
                  </Button>
                  <Button variant="secondary" size="lg" onClick={() => setPlataforma("android")}>
                    <Smartphone className="h-5 w-5" /> Android
                  </Button>
                  <Button variant="secondary" size="lg" onClick={() => setPlataforma("windows")}>
                    <Monitor className="h-5 w-5" /> Windows
                  </Button>
                </div>
              </div>
            )}

            {plataforma !== "outro" && (
              <Button variant="ghost" onClick={() => setPlataforma("outro")}>
                Ver instruções de outro aparelho
              </Button>
            )}
          </CardContent>
        </Card>

        <Button asChild variant="outline" size="lg" className="h-12">
          <a href="https://entregas.net.br/">
            <ArrowLeft className="h-5 w-5" />
            Voltar ao App Entregas.net.br
          </a>
        </Button>

        <p className="text-center text-xs text-muted-foreground pb-4">
          Entregas.net.br — Faça seu pedido com um toque, direto da tela inicial.
        </p>
      </div>
    </div>
  );
}

function Passo({ numero, children }: { numero: number; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary font-bold text-primary-foreground text-sm">
        {numero}
      </span>
      <span className="text-sm text-foreground pt-1">{children}</span>
    </li>
  );
}

function InstrucoesIphone() {
  return (
    <>
      <div className="flex items-center gap-2">
        <Apple className="h-6 w-6 text-foreground" />
        <h2 className="text-lg font-semibold text-foreground">Instalar no iPhone ou iPad</h2>
      </div>
      <ol className="flex flex-col gap-3">
        <Passo numero={1}>
          Abra este site no <strong>navegador Safari</strong> (o Safari é obrigatório para instalar).
        </Passo>
        <Passo numero={2}>
          Toque no botão <Share2 className="inline h-4 w-4 align-text-bottom" /> <strong>Compartilhar</strong>, na parte de baixo ou no topo da tela.
        </Passo>
        <Passo numero={3}>
          Role a lista e toque em <PlusSquare className="inline h-4 w-4 align-text-bottom" /> <strong>Adicionar à Tela de Início</strong>.
        </Passo>
        <Passo numero={4}>
          Toque em <strong>Adicionar</strong>. O app Entregas vai aparecer na sua tela inicial, como um aplicativo normal.
        </Passo>
      </ol>
    </>
  );
}

function InstrucoesAndroid() {
  return (
    <>
      <div className="flex items-center gap-2">
        <Smartphone className="h-6 w-6 text-foreground" />
        <h2 className="text-lg font-semibold text-foreground">Instalar no Android</h2>
      </div>
      <ol className="flex flex-col gap-3">
        <Passo numero={1}>
          Abra este site no <strong>navegador Chrome</strong>.
        </Passo>
        <Passo numero={2}>
          Toque no menu <MoreVertical className="inline h-4 w-4 align-text-bottom" /> (os três pontinhos, no canto superior direito).
        </Passo>
        <Passo numero={3}>
          Toque em <strong>Adicionar à tela inicial</strong> ou <strong>Instalar app</strong>.
        </Passo>
        <Passo numero={4}>
          Confirme tocando em <strong>Instalar</strong>. O app Entregas vai aparecer na sua tela inicial.
        </Passo>
      </ol>
    </>
  );
}

function InstrucoesWindows() {
  return (
    <>
      <div className="flex items-center gap-2">
        <Monitor className="h-6 w-6 text-foreground" />
        <h2 className="text-lg font-semibold text-foreground">Instalar no Windows</h2>
      </div>
      <ol className="flex flex-col gap-3">
        <Passo numero={1}>
          Abra este site no navegador <strong>Chrome</strong> ou <strong>Edge</strong>.
        </Passo>
        <Passo numero={2}>
          No Chrome: clique no menu <MoreVertical className="inline h-4 w-4 align-text-bottom" /> e escolha <strong>Instalar app</strong>.<br />
          No Edge: clique no menu e escolha <strong>Apps &gt; Instalar este site como um aplicativo</strong>.
        </Passo>
        <Passo numero={3}>
          Confirme a instalação. O app Entregas aparecerá no menu Iniciar e na área de trabalho.
        </Passo>
      </ol>
    </>
  );
}
