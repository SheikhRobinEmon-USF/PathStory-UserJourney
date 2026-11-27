"use client";

import { Activity, ArrowRight, Armchair, Lamp, Layers3, Radio, ShoppingBag, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { createPathStory, type Diagnostic } from "@pathstory/web";
import { eventNames } from "../../../packages/analytics";
import { products } from "../../sample-store/src/scenario";
import { type Connection } from "./api";
import { acceptDemo, recordDiagnostic } from "./demo";
import { reportLink } from "./navigation";
import { Empty, Heading, Notice } from "./ui";

type Product = typeof products[number];
const productIcons = { furniture: Armchair, lighting: Lamp, textiles: Layers3 };
const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

export function SampleStore({ connection, onChange }: { connection: Connection | null; onChange: () => void }) {
  const [consent, setConsent] = useState(false);
  const [active, setActive] = useState<Product>();
  const [cart, setCart] = useState<Product[]>([]);
  const [checkout, setCheckout] = useState(false);
  const [complete, setComplete] = useState(false);
  const [diagnostics, setDiagnostics] = useState<Diagnostic[]>([]);
  const [subject, setSubject] = useState("");
  const sdk = useRef<ReturnType<typeof createPathStory> | null>(null);
  const notify = useRef(onChange);
  useEffect(() => { notify.current = onChange; }, [onChange]);

  useEffect(() => {
    const client = createPathStory({
      projectId: "demo-store", endpoint: `${connection?.endpoint ?? ""}/v1/collect`, allowedEvents: eventNames,
      transport: connection ? undefined : (batch, signal) => acceptDemo(batch, undefined, signal),
      onDiagnostic(item) {
        if (item.event) setSubject(item.event.anonymous_id);
        setDiagnostics((items) => [item, ...items].slice(0, 12));
        if (!connection) void recordDiagnostic(item);
        if (item.status === "accepted") notify.current();
      },
    });
    sdk.current = client;
    return () => { client.dispose(); sdk.current = null; };
  }, [connection]);

  function allow(granted: boolean) {
    setConsent(granted);
    sdk.current?.setConsent(granted ? "granted" : "denied");
    if (granted) sdk.current?.page({ route: "/catalog" });
  }

  const total = cart.reduce((result, product) => result + product.price, 0);
  const cartProps = {
    cart_count: cart.length,
    amount_band: (total < 50 ? "0-49" : total < 100 ? "50-99" : total < 250 ? "100-249" : "250+") as "0-49" | "50-99" | "100-249" | "250+",
  };
  function view(product: Product) {
    setActive(product);
    sdk.current?.track("product_viewed", { product_id: product.id, category: product.category });
  }
  function add(product: Product) {
    if (cart.length >= 99) return;
    setCart([...cart, product]); setComplete(false); setCheckout(false);
    sdk.current?.track("add_to_cart", { product_id: product.id, category: product.category });
  }
  return <>
    <Heading title="Sample store" description="Test the PathStory SDK with a fictional checkout.">
      <Link className="button quiet" href={reportLink("demo-store", "events")}>Open debugger <ArrowRight size={15} /></Link></Heading>
    <section className="surface consent-banner"><span className="guidance-icon"><ShieldCheck size={20} /></span><div>
      <h2>Analytics {consent ? "on" : "off"}</h2><p>{connection ? "Events are sent to the local collector after opt-in." : "Sample events stay in the in-browser collector."}</p></div>
      <button className={`button ${consent ? "quiet" : "primary"}`} aria-pressed={consent} onClick={() => allow(!consent)}>{consent ? "Withdraw consent" : "Enable analytics"}</button>
    </section>
    <div className="store-grid">
      <section className="surface"><div className="section-bar"><div><h2>Northstar Supply</h2><p>Fictional homewares catalog</p></div><ShoppingBag size={19} className="muted" /></div><div className="products">
        {products.map((product) => { const Icon = productIcons[product.category]; return <article key={product.id} className={active?.id === product.id ? "active-product" : ""}><div className={`product-picture ${product.color}`}><Icon size={38} strokeWidth={1.2} /></div>
          <h3>{product.name}</h3><p>{currency.format(product.price)}</p><div className="button-row"><button className="button quiet" onClick={() => view(product)}>View product<span className="sr-only"> {product.name}</span></button>
          <button className="button primary" onClick={() => add(product)} disabled={cart.length >= 99}>Add to cart<span className="sr-only"> {product.name}</span></button></div>
        </article>; })}
      </div></section>
      <section className="surface cart"><div className="section-bar"><div><h2>Cart</h2><p>{cart.length} {cart.length === 1 ? "item" : "items"}</p></div></div>
        <div className="editor-body">
          {cart.length > 0 ? <><ul>{cart.map((product, index) => <li key={`${product.id}-${index}`}>{product.name}</li>)}</ul><p><strong>{currency.format(total)}</strong></p></> : <p className="muted">Your cart is empty.</p>}
          {checkout ? <><label>Optional order note<textarea placeholder="A fictional note" maxLength={120} /></label><button className="button primary" onClick={() => {
            sdk.current?.track("purchase_completed", cartProps); sdk.current?.page({ route: "/confirmation" });
            setCheckout(false); setComplete(true); setCart([]); void sdk.current?.flush();
          }}>Complete sample purchase</button></> :
          <button className="button quiet" disabled={!cart.length} onClick={() => {
            setCheckout(true); sdk.current?.track("checkout_started", cartProps); sdk.current?.page({ route: "/checkout" });
          }}>Start checkout</button>}
          {complete && <Notice type="success">Sample order completed.</Notice>}
        </div>
      </section>
    </div>
    <section className="surface"><div className="section-bar"><div><h2>Delivery log</h2><p>Queue and collector acknowledgements for this tab.</p></div>
      <button className="button quiet" onClick={() => void sdk.current?.flush()} disabled={!consent}><Radio size={15} /> Flush events</button></div>
      {diagnostics.length ? <div className="table-scroll"><table><caption className="sr-only">SDK delivery diagnostics</caption><thead><tr><th scope="col">Event</th><th scope="col">Status</th><th scope="col">Detail</th></tr></thead><tbody>
      {diagnostics.map((item, index) => <tr key={index}><td><code>{item.event?.event_name ?? "Validation"}</code></td><td>{item.status}</td><td>{item.reason ?? "—"}</td></tr>)}</tbody></table></div> :
      <Empty>There are no analytics events in this tab.</Empty>}
      {subject && <div className="panel-foot"><Activity size={15} /> Demo subject <code>{subject}</code> <Link className="text-link" href={reportLink("demo-store", "settings")}>Manage data</Link></div>}
    </section>
  </>;
}
