import { BedDouble, Ruler } from "lucide-react";
import { KIND, askShort, perAcre, shortUgx, sizeText, type SaleKind } from "@/lib/sales";
import { CardShell, Facts, Price, Where } from "./PropertyCard";
import { cardSlides } from "@/lib/card-photos";
import { saleHref } from "@/lib/seo";

export type SaleRow = {
  id: number; kind: string; title: string; price: number; usdPrice?: number | null; negotiable: boolean; location: string; photoId: number | null; status: string;
  sizeValue: number | null; sizeUnit: string | null; plotDims: string | null; bedrooms: number | null; titleStatus: string; titleVerified: boolean;
  publishedAt?: Date | null; videoUrl?: string | null; _count?: { photos: number }; photos?: { fileId: number }[];
};

export function SaleCard({ l, href = saleHref(l), className = "" }: { l: SaleRow; href?: string; className?: string }) {
  const size = sizeText(l);
  const pa = l.kind === "land" || l.kind === "farm" ? perAcre(l) : null;
  return (
    <CardShell href={href} photoId={l.photoId} alt={l.title} tag={`For sale · ${KIND[l.kind as SaleKind]?.label ?? l.kind}`} tagTone="bg-gold-400 text-brand-950"
      verified={l.titleVerified && "Title verified"} photos={l._count?.photos} slides={cardSlides(l.photoId, l.photos)} video={!!l.videoUrl} save={{ kind: "sale", id: l.id }}
      isNew={!!l.publishedAt && l.status === "active" && Date.now() - l.publishedAt.getTime() < 14 * 86_400_000}
      corner={l.status === "under_offer" && <span className="pill absolute bottom-3 left-3 bg-brand-950/85 text-white">Under offer</span>}
      className={className}>
      <Price amount={askShort(l)} note={<>
        {!!l.usdPrice && <span className="text-[12px] text-stone-500">about {shortUgx(l.price)}</span>}
        {l.negotiable && <span className="text-[12px] text-stone-500">negotiable</span>}
        {pa && <span className="text-[12px] text-stone-500">· {shortUgx(pa).replace("UGX ", "")}/acre</span>}
      </>} />
      <div className="mt-1 line-clamp-1 text-sm font-semibold text-stone-800">{l.title}</div>
      <Where text={l.location} />
      <Facts>
        {size && <span className="flex items-center gap-1.5"><Ruler className="h-4 w-4 text-stone-400" /> {size}</span>}
        {l.bedrooms != null && l.bedrooms > 0 && <span className="flex items-center gap-1.5"><BedDouble className="h-4 w-4 text-stone-400" /> {l.bedrooms} bed</span>}
        {!l.titleVerified && l.titleStatus === "titled" && <span className="text-stone-500">Has land title</span>}
      </Facts>
    </CardShell>
  );
}
