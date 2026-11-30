/* eslint-disable @next/next/no-img-element -- Authenticated image route must receive the browser session cookie. */
import styles from "./ranzen.module.css";
export default function ProductImage({ url, label }: { url: string; label: string }) {
  return url ? <img className={styles.image} src={url} alt={label} loading="lazy" referrerPolicy="no-referrer"
    onError={event => { event.currentTarget.alt = "Bild nicht erreichbar – " + label; }}/> : <div className={styles.placeholder}>Noch kein Produktbild<br/>Bild in der Verwaltung ergänzen</div>;
}
