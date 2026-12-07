import { AsilPosTile } from "@/components/brand";

/** AkmanOS kabuğundaki logo yuvası: AsilPOS uygulama ikonu (panelin kenar çubuğuyla aynı) */
export function BrandLogoMark({ className }: { src?: string; alt?: string; className?: string }) {
  return <AsilPosTile className={className ?? "size-8 rounded-[7px]"} />;
}
