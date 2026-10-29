/** Only credential-free managed-key origins may load Maps or send their origin. */
export function trackingMapOriginAllowed(hostname: string) {
  const host = hostname.toLowerCase();
  return host.endsWith(".lovable.app") ||
    (host.endsWith(".lovableproject.com") && !host.includes("-devserver-"));
}