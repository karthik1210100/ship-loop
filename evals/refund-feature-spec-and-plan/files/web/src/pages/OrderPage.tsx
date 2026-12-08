import { useEffect, useState } from "react";
import { request } from "../api/client";

export function OrderPage({ id }: { id: number }) {
  const [order, setOrder] = useState<any>(null);
  useEffect(() => {
    request(`/api/v1/orders/${id}`).then(setOrder);
  }, [id]);
  if (!order) return <p>Loading…</p>;
  return (
    <section>
      <h1>Order #{order.data.id}</h1>
      <p>Status: {order.data.attributes.status}</p>
    </section>
  );
}
