import { useEffect, useRef, useState } from "react";
import { MapPin } from "lucide-react";
import { TRACKING_ORIGIN } from "@/lib/tracking.shared";
import { Button } from "@/components/ui/button";

type Coord = { lat: number; lng: number };
type Marker = { setPosition: (p: Coord) => void; setMap: (m: MapInstance | null) => void };
type MapInstance = { fitBounds: (b: Bounds) => void };
type Bounds = { extend: (p: Coord) => void };
type MapsApi = {
  Map: new (el: HTMLElement, options: { center: Coord; zoom: number; clickableIcons: boolean; mapTypeControl: boolean; streetViewControl: boolean }) => MapInstance;
  Marker: new (options: { map: MapInstance; position: Coord; title: string; label: string }) => Marker;
  LatLngBounds: new () => Bounds;
};
declare global { interface Window { entregaMapReady?: () => void; google?: { maps: MapsApi }; gm_authFailure?: () => void } }
let carregamento: Promise<MapsApi> | undefined;
function carregarMaps() {
  if (carregamento) return carregamento;
  carregamento = new Promise<MapsApi>((resolve, reject) => {
    const key = import.meta.env["VITE_LOVABLE_CONNECTOR_GOOGLE_MAPS_BROWSER_KEY"];
    const tracking = import.meta.env["VITE_LOVABLE_CONNECTOR_GOOGLE_MAPS_TRACKING_ID"];
    if (!key) { reject(new Error("Mapa indisponível")); return; }
    if (window.google?.maps.Map) { resolve(window.google.maps); return; }
    window.entregaMapReady = () => { if (window.google?.maps.Map) resolve(window.google.maps); else reject(new Error("Mapa indisponível")); };
    const script = document.createElement("script");
    script.async = true;
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&loading=async&callback=entregaMapReady&channel=${encodeURIComponent(tracking ?? "")}&language=pt-BR&region=BR`;
    script.onerror = () => reject(new Error("Mapa indisponível"));
    document.head.appendChild(script);
  });
  return carregamento;
}

export function DeliveryMap({ token, entregador, destino, onFailure }: { token: string; entregador: Coord | null; destino: Coord; onFailure: () => void }) {
  const el = useRef<HTMLDivElement>(null);
  const [fora, setFora] = useState(false);
  const [api, setApi] = useState<MapsApi | null>(null);
  const map = useRef<MapInstance | null>(null);
  const courier = useRef<Marker | null>(null);
  const destination = useRef<Marker | null>(null);
  const framed = useRef(false);
  const falha = useRef(onFailure); falha.current = onFailure;
  useEffect(() => {
    if (!window.location.hostname.endsWith(".lovable.app")) { setFora(true); return; }
    let cancel = false;
    const timer = window.setTimeout(() => falha.current(), 15000);
    window.gm_authFailure = () => falha.current();
    carregarMaps().then(m => { if (!cancel) { clearTimeout(timer); setApi(m); } }).catch(() => { if (!cancel) falha.current(); });
    return () => { cancel = true; clearTimeout(timer); delete window.gm_authFailure; };
  }, []);
  useEffect(() => {
    if (!api || !el.current) return;
    if (!map.current) map.current = new api.Map(el.current, { center: destino, zoom: 15, clickableIcons: false, mapTypeControl: false, streetViewControl: false });
    if (!destination.current) destination.current = new api.Marker({ map: map.current, position: destino, title: "Endereço de destino", label: "D" });
    destination.current.setPosition(destino);
    if (entregador) {
      if (!courier.current) courier.current = new api.Marker({ map: map.current, position: entregador, title: "Entregador", label: "E" });
      courier.current.setMap(map.current); courier.current.setPosition(entregador);
      if (!framed.current) { const bounds = new api.LatLngBounds(); bounds.extend(destino); bounds.extend(entregador); map.current.fitBounds(bounds); framed.current = true; }
    } else courier.current?.setMap(null);
  }, [api, entregador?.lat, entregador?.lng, destino.lat, destino.lng]);
  useEffect(() => () => { courier.current?.setMap(null); destination.current?.setMap(null); }, []);
  if (fora) return <div className="h-[440px] flex flex-col items-center justify-center gap-4 bg-muted"><MapPin className="h-8 w-8 text-primary" /><Button asChild><a href={`${TRACKING_ORIGIN}/rastrear/${token}`}>Abrir mapa da entrega</a></Button></div>;
  return <div ref={el} className="h-[440px] md:h-[540px] w-full bg-muted" aria-label="Mapa da entrega" />;
}