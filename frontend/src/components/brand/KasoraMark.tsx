import Image from "next/image";
import { cn } from "@/lib/utils";

/**
 * Official KASORA AI identity mark, using the supplied hub-and-nodes artwork.
 * The complete artwork is preserved in the image. The animated variant gives
 * a brief, occasional pulse; hover and press interactions replay the effect.
 */
export function KasoraMark({
  className,
  animated = false,
  title,
}: {
  className?: string;
  animated?: boolean;
  title?: string;
}) {
  return (
    <span
      className={cn("kasora-mark", animated && "kasora-animated", className)}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <Image
        src="/kasora-logo.webp"
        alt=""
        width={200}
        height={200}
        unoptimized
        draggable={false}
        className="kasora-mark-image"
      />
    </span>
  );
}
