import { z } from "zod";

export const TRACCAR_RECEIVER = "https://entregasrj.lovable.app/api/public/traccar";
export const TRACCAR_INSTALL = "https://www.traccar.org/client/";
export const traccarIdSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const traccarPositionSchema = z.object({
  id: traccarIdSchema,
  lat: z.preprocess(value => value === "" ? undefined : value, z.coerce.number().finite().min(-90).max(90)),
  lon: z.preprocess(value => value === "" ? undefined : value, z.coerce.number().finite().min(-180).max(180)),
  accuracy: z.coerce.number().finite().min(0).max(100_000).default(0),
  timestamp: z.coerce.number().finite().positive(),
});
export function comandoTraccar(entregasEmRota: number) {
  return entregasEmRota > 0 ? "positionPeriodic" : "positionStop";
}
export function coletaTraccarValida(coleta: number, saida: number, ultima: number | null, agora: number) {
  return Number.isFinite(coleta) && coleta >= saida && coleta <= agora + 30_000 && coleta >= agora - 120_000 && (ultima === null || coleta > ultima);
}
export function configuracaoTraccarLink(id: string) {
  return `org.traccar.client://configure?${new URLSearchParams({ url: TRACCAR_RECEIVER, id: traccarIdSchema.parse(id), accuracy: "highest", interval: "10", distance: "0" })}`;
}