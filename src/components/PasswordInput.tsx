import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

type Props = Omit<React.ComponentProps<typeof Input>, "type"> & {
  /** Texto para leitores de tela no botão de mostrar/ocultar */
  toggleLabel?: string;
};

export function PasswordInput({ className, toggleLabel = "Mostrar senha", ...props }: Props) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <Input
        {...props}
        type={visible ? "text" : "password"}
        className={className ? `${className} pr-10` : "pr-10"}
      />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        tabIndex={-1}
        aria-label={visible ? "Ocultar senha" : toggleLabel}
        title={visible ? "Ocultar senha" : toggleLabel}
        onClick={() => setVisible((v) => !v)}
        className="absolute right-0 top-0 h-full w-10 text-muted-foreground hover:text-foreground"
      >
        {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </Button>
    </div>
  );
}
