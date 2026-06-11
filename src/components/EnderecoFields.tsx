import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { buscarCEP } from "@/lib/api/brasil";
import { formatCEP } from "@/lib/validators";
import { toast } from "sonner";

export interface EnderecoData {
  cep: string;
  logradouro: string;
  numero: string;
  complemento: string;
  bairro: string;
  cidade: string;
  uf: string;
}

interface Props {
  value: EnderecoData;
  onChange: (v: EnderecoData) => void;
}

export function EnderecoFields({ value, onChange }: Props) {
  const [loading, setLoading] = useState(false);

  async function handleCepBlur() {
    if (!value.cep || value.cep.replace(/\D/g, "").length !== 8) return;
    setLoading(true);
    const r = await buscarCEP(value.cep);
    setLoading(false);
    if (!r) {
      toast.error("CEP não encontrado");
      return;
    }
    onChange({
      ...value,
      logradouro: r.logradouro,
      bairro: r.bairro,
      cidade: r.cidade,
      uf: r.uf,
    });
  }

  const set = (k: keyof EnderecoData, v: string) => onChange({ ...value, [k]: v });

  return (
    <div className="grid grid-cols-12 gap-3">
      <div className="col-span-12 md:col-span-3 space-y-2">
        <Label>CEP</Label>
        <Input
          value={value.cep}
          onChange={(e) => set("cep", formatCEP(e.target.value))}
          onBlur={handleCepBlur}
          placeholder="00000-000"
          disabled={loading}
        />
      </div>
      <div className="col-span-12 md:col-span-7 space-y-2">
        <Label>Logradouro</Label>
        <Input value={value.logradouro} onChange={(e) => set("logradouro", e.target.value)} />
      </div>
      <div className="col-span-6 md:col-span-2 space-y-2">
        <Label>Número</Label>
        <Input value={value.numero} onChange={(e) => set("numero", e.target.value)} />
      </div>
      <div className="col-span-12 md:col-span-4 space-y-2">
        <Label>Complemento</Label>
        <Input value={value.complemento} onChange={(e) => set("complemento", e.target.value)} />
      </div>
      <div className="col-span-12 md:col-span-4 space-y-2">
        <Label>Bairro</Label>
        <Input value={value.bairro} onChange={(e) => set("bairro", e.target.value)} />
      </div>
      <div className="col-span-8 md:col-span-3 space-y-2">
        <Label>Cidade</Label>
        <Input value={value.cidade} onChange={(e) => set("cidade", e.target.value)} />
      </div>
      <div className="col-span-4 md:col-span-1 space-y-2">
        <Label>UF</Label>
        <Input value={value.uf} maxLength={2} onChange={(e) => set("uf", e.target.value.toUpperCase())} />
      </div>
    </div>
  );
}

export const emptyEndereco: EnderecoData = {
  cep: "",
  logradouro: "",
  numero: "",
  complemento: "",
  bairro: "",
  cidade: "",
  uf: "",
};
