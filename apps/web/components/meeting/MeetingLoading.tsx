import { Mascot } from "@/components/SkyArt";
import styles from "./MeetingLoading.module.css";

export function MeetingLoading({ label, fullPage = false }: { label: string; fullPage?: boolean }) {
  const status = (
    <div role="status" className={styles.status}>
      <Mascot pose="wait" />
      <p>{label}</p>
    </div>
  );
  return fullPage ? <main className={styles.page}>{status}</main> : status;
}
