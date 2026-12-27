import Image from "next/image";
import { useTranslations } from "next-intl";
import arno from "@/assets/photos/arno.webp";
import balconies from "@/assets/photos/balconies.webp";
import bicycle from "@/assets/photos/bicycle.webp";
import coffee from "@/assets/photos/coffee.webp";
import duomo from "@/assets/photos/duomo.webp";
import florence from "@/assets/photos/florence.webp";
import graduation from "@/assets/photos/graduation.webp";
import homework from "@/assets/photos/homework.webp";
import pisa from "@/assets/photos/pisa.webp";
import shutters from "@/assets/photos/shutters.webp";
import students from "@/assets/photos/students.webp";
import airplaneWindow from "@/assets/photos/window.webp";

const photos = {
  arno,
  balconies,
  bicycle,
  coffee,
  duomo,
  florence,
  graduation,
  homework,
  pisa,
  shutters,
  students,
  window: airplaneWindow,
};
export type PhotoName = keyof typeof photos;

interface PhotoProps {
  name: PhotoName;
  /** How wide the photo appears, so phones download a smaller file. */
  sizes: string;
  className?: string;
  /** Set on the first screen's main photo only. */
  priority?: boolean;
}

/** Fills its parent, which must be positioned and have a size. */
export function Photo({ name, sizes, className = "", priority = false }: PhotoProps) {
  const t = useTranslations("photos");
  return (
    <Image
      src={photos[name]}
      alt={t(name)}
      fill
      sizes={sizes}
      placeholder="blur"
      preload={priority}
      className={`object-cover ${className}`}
    />
  );
}
