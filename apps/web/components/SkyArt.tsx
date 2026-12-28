import Image from "next/image";
import styles from "./SkyArt.module.css";

const stamps = { friend: "coffee", study: "book", business: "case" };

export function Stamp({ category }: { category: string }) {
  const key = category.toLowerCase();
  const icon = key === "study" || key === "business" ? stamps[key] : stamps.friend;
  return (
    <span aria-hidden="true" className={`${styles.stamp} ${styles[icon]}`}>
      <Image src={`/sky/${icon}.svg`} alt="" width={27} height={27} />
    </span>
  );
}

export function Mascot({ pose }: { pose: "rest" | "wave" | "wait" | "lost" }) {
  return (
    <div aria-hidden="true" className={styles[pose]}>
      <Image src="/sky/poses.png" width={1536} height={1024} sizes="516px" alt="" />
      {pose === "wave" && (
        <>
          <Image src="/sky/spark.svg" width={18} height={18} alt="" />
          <Image src="/sky/star.svg" width={15} height={15} alt="" />
        </>
      )}
    </div>
  );
}
