import { useMemo, useState, type ReactNode } from "react";
import { TableHead } from "@/components/ui/table";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { cn } from "@/lib/utils";

export type SortDir = "asc" | "desc";
export type SortState = { key: string; dir: SortDir } | null;

function getByPath(obj: any, path: string): any {
  return path.split(".").reduce((o, k) => (o == null ? o : o[k]), obj);
}

export function useSortableData<T extends Record<string, any>>(
  data: T[],
  initial?: { key: string; dir?: SortDir },
) {
  const [sort, setSort] = useState<SortState>(
    initial ? { key: initial.key, dir: initial.dir ?? "asc" } : null,
  );
  const sorted = useMemo(() => {
    if (!sort) return data;
    const out = [...data].sort((a, b) => {
      const av = getByPath(a, sort.key);
      const bv = getByPath(b, sort.key);
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      const an = Number(av);
      const bn = Number(bv);
      if (!Number.isNaN(an) && !Number.isNaN(bn) && typeof av !== "string" && typeof bv !== "string") {
        return an - bn;
      }
      // numeric strings
      if (typeof av === "string" && typeof bv === "string" && !Number.isNaN(an) && !Number.isNaN(bn) && av.trim() !== "" && bv.trim() !== "") {
        return an - bn;
      }
      const sa = String(av).toLowerCase();
      const sb = String(bv).toLowerCase();
      // try date parse
      const da = Date.parse(sa);
      const db = Date.parse(sb);
      if (!Number.isNaN(da) && !Number.isNaN(db) && sa.length >= 8 && sb.length >= 8) {
        return da - db;
      }
      return sa.localeCompare(sb, "pt-BR");
    });
    if (sort.dir === "desc") out.reverse();
    return out;
  }, [data, sort]);

  function toggle(key: string) {
    setSort((s) => {
      if (!s || s.key !== key) return { key, dir: "asc" };
      if (s.dir === "asc") return { key, dir: "desc" };
      return null;
    });
  }
  return { sorted, sort, toggle };
}

export function SortableHead({
  sortKey,
  sort,
  onSort,
  children,
  className,
}: {
  sortKey: string;
  sort: SortState;
  onSort: (k: string) => void;
  children: ReactNode;
  className?: string;
}) {
  const active = sort?.key === sortKey;
  const Icon = !active ? ArrowUpDown : sort!.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <TableHead
      className={cn("cursor-pointer select-none hover:bg-muted/50", className)}
      onClick={() => onSort(sortKey)}
    >
      <span className={cn("inline-flex items-center gap-1", className?.includes("text-right") && "justify-end w-full")}>
        {children}
        <Icon className={cn("h-3 w-3", active ? "opacity-100" : "opacity-40")} />
      </span>
    </TableHead>
  );
}
