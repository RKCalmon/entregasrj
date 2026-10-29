import { Input } from "@/components/ui/input";
import { forwardRef, useEffect, useState } from "react";

interface Props {
  value: number | string;
  onChange: (value: number) => void;
  onBlur?: () => void;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
  id?: string;
  "aria-label"?: string;
}

const formatBRL = (n: number) =>
  n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/**
 * Input formatado em Real brasileiro (R$ 0,00).
 * Ao focar, o conteúdo é totalmente selecionado para que o valor padrão (0,00)
 * seja imediatamente substituído pela digitação do usuário.
 */
export const CurrencyInput = forwardRef<HTMLInputElement, Props>(function CurrencyInput(
  { value, onChange, onBlur, disabled, placeholder, className, id, ...rest },
  ref,
) {
  const numeric = typeof value === "number" ? value : Number(value || 0);
  const [text, setText] = useState<string>(formatBRL(numeric || 0));

  useEffect(() => {
    setText(formatBRL(numeric || 0));
  }, [numeric]);

  return (
    <Input
      id={id}
      ref={ref}
      type="text"
      inputMode="decimal"
      disabled={disabled}
      placeholder={placeholder ?? "R$ 0,00"}
      {...rest}
      className={className}
      value={text}
      onFocus={(e) => e.target.select()}
      onClick={(e) => (e.target as HTMLInputElement).select()}
      onChange={(e) => {
        // Mantém apenas dígitos; trata o valor como centavos.
        const digits = e.target.value.replace(/\D/g, "");
        const cents = digits === "" ? 0 : parseInt(digits, 10);
        const n = cents / 100;
        setText(formatBRL(n));
        onChange(n);
      }}
      onBlur={() => { setText(formatBRL(numeric || 0)); onBlur?.(); }}
    />
  );
});
