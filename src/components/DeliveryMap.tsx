import { useEffect, useRef, useState } from "react";
import { MapPin } from "lucide-react";
import { trackingMapOriginAllowed } from "@/lib/tracking-map";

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
  const pending = new Promise<MapsApi>((resolve, reject) => {
    const key = import.meta.env["VITE_LOVABLE_CONNECTOR_GOOGLE_MAPS_BROWSER_KEY"];
    const tracking = import.meta.env["VITE_LOVABLE_CONNECTOR_GOOGLE_MAPS_TRACKING_ID"];
    if (!key) { reject(new Error("Mapa indisponível")); return; }
    if (window.google?.maps.Map) { resolve(window.google.maps); return; }
    const script = document.createElement("script");
    const timer = window.setTimeout(() => fail(), 15000);
    function fail() {
      window.clearTimeout(timer);
      script.remove();
      delete window.entregaMapReady;
      reject(new Error("Mapa indisponível"));
    }
    window.entregaMapReady = () => {
      window.clearTimeout(timer);
      if (window.google?.maps.Map) resolve(window.google.maps); else fail();
    };
    script.async = true;
    // Send only the authorized origin, never the private tracking token in the URL.
    script.referrerPolicy = "origin";
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&loading=async&callback=entregaMapReady&channel=${encodeURIComponent(tracking ?? "")}&language=pt-BR&region=BR`;
    script.onerror = fail;
    document.head.appendChild(script);
  });
  carregamento = pending.catch(error => { carregamento = undefined; throw error; });
  return carregamento;
}

export function DeliveryMap({ entregador, destino, onFailure }: { entregador: Coord | null; destino: Coord; onFailure: () => void }) {
  const el = useRef<HTMLDivElement>(null);
  const [fora, setFora] = useState(false);
  const [api, setApi] = useState<MapsApi | null>(null);
  const map = useRef<MapInstance | null>(null);
  const courier = useRef<Marker | null>(null);
  const destination = useRef<Marker | null>(null);
  const framed = useRef(false);
  const falha = useRef(onFailure); falha.current = onFailure;
  useEffect(() => {
    if (!trackingMapOriginAllowed(window.location.hostname)) { setFora(true); return; }
    let cancel = false;
    const timer = window.setTimeout(() => falha.current(), 15000);
    window.gm_authFailure = () => falha.current();
    carregarMaps().then(m => { if (!cancel) { clearTimeout(timer); setApi(m); } }).catch(() => { if (!cancel) falha.current(); });
    return () => { cancel = true; clearTimeout(timer); delete window.gm_authFailure; };
  }, []);
  useEffect(() => {
    if (!api || !el.current) return;
    try {
    if (!map.current) map.current = new api.Map(el.current, { center: destino, zoom: 15, clickableIcons: false, mapTypeControl: false, streetViewControl: false });
    if (!destination.current) destination.current = new api.Marker({ map: map.current, position: destino, title: "Endereço de destino", label: "D" });
    destination.current.setPosition(destino);
    if (entregador) {
      if (!courier.current) courier.current = new api.Marker({ map: map.current, position: entregador, title: "Entregador", label: "E" });
      courier.current.setMap(map.current); courier.current.setPosition(entregador);
      if (!framed.current) { const bounds = new api.LatLngBounds(); bounds.extend(destino); bounds.extend(entregador); map.current.fitBounds(bounds); framed.current = true; }
    } else courier.current?.setMap(null);
    } catch { falha.current(); }
  }, [api, entregador?.lat, entregador?.lng, destino.lat, destino.lng]);
  useEffect(() => () => { courier.current?.setMap(null); destination.current?.setMap(null); }, []);
  if (fora) return <div className="h-[440px] flex flex-col items-center justify-center gap-4 bg-muted px-5 text-center"><MapPin className="h-8 w-8 text-primary" /><p className="font-semibold">Mapa indisponível neste endereço.</p><p className="text-sm text-muted-foreground">O acesso ao mapa precisa ser liberado pelo responsável pelo sistema.</p></div>;
  return <div ref={el} className="h-[440px] md:h-[540px] w-full bg-muted" aria-label="Mapa da entrega" />;
}