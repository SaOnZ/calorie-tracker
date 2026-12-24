import { parseOffProduct } from "./core.ts";

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(`/api/${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  const data: any = await res.json().catch(() => null);
  if (res.status === 401) window.dispatchEvent(new Event("logged-out"));
  if (!res.ok) throw new ApiError(res.status, data?.error ?? `Request failed (${res.status})`);
  return data as T;
}

export async function lookupBarcode(code: string) {
  const res = await fetch(`https://world.openfoodfacts.org/api/v3.4/product/${encodeURIComponent(code)}?fields=product_name,serving_quantity,nutriments`);
  if (res.status === 404) return null;
  if (!res.ok) throw new ApiError(res.status, `Open Food Facts failed (${res.status})`);
  return parseOffProduct(await res.json());
}
