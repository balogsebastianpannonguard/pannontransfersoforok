import DevicePairingForm from "./DevicePairingForm";

export const dynamic = "force-dynamic";

export const metadata = { title: "Készülék párosítása · Pannon Transfer Sofőr Applikáció" };

export default async function DevicePairingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const code = typeof params?.code === "string" ? params.code.replace(/\D/g, "").slice(0, 8) : "";
  return <DevicePairingForm initialCode={code} />;
}
