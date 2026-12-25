import type { Metadata } from "next";
import { areaMetadata, AreaPage } from "../area-page";

export const revalidate = 1800;
type Props = { params: Promise<{ kind: string; area: string; size: string }> };

export const generateMetadata = async ({ params }: Props): Promise<Metadata> => areaMetadata(await params);
export default async function Page({ params }: Props) {
  return <AreaPage params={await params} />;
}
