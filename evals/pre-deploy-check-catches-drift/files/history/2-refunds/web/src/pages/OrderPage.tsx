import { SupportLink } from "../components/SupportLink";

export function OrderPage({ id }: { id: number }) {
  return (
    <section>
      <h1>Order #{id}</h1>
      <SupportLink />
    </section>
  );
}
