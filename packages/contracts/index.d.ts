type Product = { product_id: `p-${number}`; category: "furniture" | "lighting" | "textiles" };
type Checkout = { cart_count: number; amount_band: "0-49" | "50-99" | "100-249" | "250+" };
export interface EventProperties {
  page_viewed: { route: "/" | "/catalog" | "/cart" | "/checkout" | "/confirmation" };
  product_viewed: Product;
  add_to_cart: Product;
  checkout_started: Checkout;
  purchase_completed: Checkout;
  shipping_viewed: Record<string, never>;
  app_opened: Record<string, never>;
  signup_started: Record<string, never>;
  signup_completed: Record<string, never>;
}
export type EventName = keyof EventProperties;
export type EventEnvelope = {
  [K in EventName]: {
    schema_version: "1.0";
    event_id: string;
    project_id: string;
    anonymous_id: string;
    user_id?: string;
    session_id: string;
    event_name: K;
    occurred_at: string;
    properties: EventProperties[K];
    consent_category: "analytics";
  };
}[EventName];
export const trackingPlan: { version: "1.0"; events: Record<EventName, { properties: Record<string, unknown> }> };
export function validProperties(name: string, properties: unknown): boolean;
export function validEnvelope(event: unknown): event is EventEnvelope;
