import { SiteHeader } from "../../../site-header";
import { getSession } from "../../../../lib/graph-data";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function SessionHeader({ params }) {
  const { id } = await params;
  const session = UUID.test(id) ? await getSession(id) : null;

  return (
    <SiteHeader
      title={
        session ? (session.title ?? "Untitled session") : null
      }
    />
  );
}
