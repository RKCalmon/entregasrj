import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { ArrowLeft } from "lucide-react";

export function BackToPortal() {
  return (
    <div className="pt-4">
      <Link to="/portal">
        <Button variant="outline" className="w-full">
          <ArrowLeft className="h-4 w-4 mr-2" /> Voltar ao início
        </Button>
      </Link>
    </div>
  );
}
