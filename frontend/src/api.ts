export async function api<T = unknown>(path: string, body?: unknown): Promise<T> {
  const res = await fetch("/api" + path, body === undefined ? undefined :
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({ error: "Server unavailable" }));
  if (!res.ok) throw new Error(json.error ?? "Request failed");
  return json.data;
}
export type User = { id: number; name: string; role: "CUSTOMER" | "OWNER" };
export type Entry = { id: number; token: number; status: string; name: string; service: string; position: number; eta: number; business: string };
export type Business = { id: number; name: string; category: string; city: string; isOpen: boolean; waiting: number; newWait: number;
  services: { id: number; name: string; minutes: number }[] };
export type Owned = { id: number; name: string; isOpen: boolean; waiting: number; served: number; entries: Entry[] };
