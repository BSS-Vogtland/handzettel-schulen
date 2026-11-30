import Link from "next/link";
import Image from "next/image";
import type { ReactNode } from "react";
import AdminLogoutButton from "@/components/AdminLogoutButton";
import styles from "./ranzen.module.css";
export default function RanzenShell({ children, admin, preview }: { children: ReactNode; admin?: boolean; preview: boolean }) {
  const hostedTest = process.env.RANZEN_HOSTED_TEST === "1";
  return <main className={styles.shell}>
    {preview && <div className={styles.testBanner}>LOKALE TESTUMGEBUNG · Isolierte Testaufträge · Kein Rechnungs-, Zahlungs- oder E-Mail-Versand</div>}
    {hostedTest && <div className={styles.testBanner}>GEHOSTETE TESTUMGEBUNG · Synthetische Aufträge · Mailvorschau</div>}
    <header className={styles.header}>
      <Link href={hostedTest ? "/admin/ranzen" : "/admin"} className={styles.logo}><Image src="/handzettel-logo.png" alt="Handzettel Schulen" width={56} height={56}/><span>Handzettel Schulen<small>Ranzen & Messe</small></span></Link>
      <nav aria-label="Ranzenbereich"><Link href={admin ? "/ranzenmesse" : "/admin/ranzen"}>{admin ? "Zur Ranzenauswahl" : "Sortiment verwalten"}</Link>{!hostedTest && <Link href="/admin">Administration</Link>}<AdminLogoutButton/></nav>
    </header>
    {children}
  </main>;
}
