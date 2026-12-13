const DUBAI = "Asia/Dubai";

export const time = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: DUBAI });
export const dateTime = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: DUBAI });
export const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: DUBAI });
export const usd = (micros: number) => (micros / 1e6 < 0.01 ? `$${(micros / 1e6).toFixed(4)}` : `$${(micros / 1e6).toFixed(2)}`);
export const aed = (n: number) => `AED ${n.toLocaleString("en-US")}`;
export const ms = (n: number) => (n < 1000 ? `${n} ms` : n < 60_000 ? `${(n / 1000).toFixed(1)} s` : `${Math.round(n / 60_000)} min`);
export const short = (h: string | null | undefined, n = 10) => (h ? h.slice(0, n) : "none");
export const int = (n: number) => n.toLocaleString("en-US");
