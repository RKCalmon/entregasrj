import { Input } from "@/components/ui/input";
import { isValidCPF, isValidCNPJ, onlyDigits } from "@/lib/validators";
import { cn } from "@/lib/utils";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import * as React from "react";

interface Props extends Omit<React.ComponentProps<typeof Input>, "type"> {
  value: string;
  kind?: "cpf" | "cnpj";
  required?: boolean;
}

/**
 * Input de CPF/CNPJ com validação visual em tempo real.
 * Mostra borda vermelha + mensagem quando o documento está incompleto/incorreto
 * e bloqueia o envio via aria-invalid + validity customizada.
 */
export function DocumentoInput({ value, kind = "cpf", required, className, onChange, ...rest }: Props) {
  const ref = React.useRef<HTMLInputElement>(null);
  const digits = onlyDigits(value);
  const expectedLen = kind === "cpf" ? 11 : 14;
  const isEmpty = digits.length === 0;
  const isComplete = digits.length === expectedLen;
  const isValid = isComplete && (kind === "cpf" ? isValidCPF(value) : isValidCNPJ(value));
  const showError = !isEmpty && !isValid;

  // Bloqueia o submit nativo do form quando inválido.
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (showError) {
      el.setCustomValidity(kind === "cpf" ? "CPF inválido" : "CNPJ inválido");
    } else if (required && isEmpty) {
      el.setCustomValidity("Preencha este campo");
    } else {
      el.setCustomValidity("");
    }
  }, [showError, isEmpty, required, kind]);

  return (
    <div className="space-y-1">
      <div className="relative">
        <Input
          ref={ref}
          inputMode="numeric"
          required={required}
          aria-invalid={showError}
          className={cn(showError && "border-destructive focus-visible:ring-destructive pr-9", isValid && "pr-9", className)}
          value={value}
          onChange={onChange}
          {...rest}
        />
        {showError && <AlertCircle className="absolute right-2 top-1/2 -translate-y-1/2 h-4 w-4 text-destructive" />}
        {isValid && <CheckCircle2 className="absolute right-2 top-1/2 -translate-y-1/2 h-4 w-4 text-success" />}
      </div>
      {showError && (
        <p className="text-xs text-destructive">
          {kind === "cpf" ? "CPF inválido. Verifique os dígitos." : "CNPJ inválido. Verifique os dígitos."}
        </p>
      )}
    </div>
  );
}
