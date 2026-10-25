export function fiadoAutorizado(cliente?: { pode_comprar_fiado?: boolean | null } | null): boolean {
  return cliente?.pode_comprar_fiado === true;
}