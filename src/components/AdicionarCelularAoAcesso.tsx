import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Smartphone } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { adicionarCelularAoAcesso } from "@/lib/usuarios.functions";

/**
 * Botão "Adicionar celular ao acesso" do diálogo de edição (clientes e equipe), só para um
 * cadastro já ligado a uma conta. Acrescenta o celular digitado no campo Telefone (ou, sem ele,
 * o WhatsApp) aos celulares da conta: é o caminho de quem trocou de número e deixou de ver uma
 * loja. O servidor confere quem pode (gerente, admin ou Master desta loja).
 */
export function AdicionarCelularAoAcesso({ tabela, cadastroId, celular }: {
  tabela: "clientes" | "funcionarios"; cadastroId: string; celular: string;
}) {
  const adicionar = useServerFn(adicionarCelularAoAcesso);
  const [enviando, setEnviando] = useState(false);
  const digitos = String(celular ?? "").replace(/\D/g, "");

  async function clicar() {
    if (digitos.length < 10) { toast.error("Informe o celular com DDD no campo Telefone."); return; }
    setEnviando(true);
    try {
      const r = await adicionar({ data: { tabela, cadastroId, celular: digitos } });
      toast.success(r.adicionado ? "Celular adicionado ao acesso da pessoa." : "Esse celular já era do acesso da pessoa.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível adicionar o celular ao acesso.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <Button type="button" variant="outline" size="sm" className="self-start" onClick={clicar} disabled={enviando}>
        <Smartphone className="mr-2 h-4 w-4" /> Adicionar celular ao acesso
      </Button>
      <p className="text-xs text-muted-foreground">
        Quando a pessoa trocou de número: confira com ela e adicione o celular do campo acima ao acesso dela.
      </p>
    </div>
  );
}
