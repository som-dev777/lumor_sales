import type { Metadata } from "next";
import Link from "next/link";
import { BookOpenCheck, Factory, Library, PlugZap, SlidersHorizontal, Users } from "lucide-react";
import { PageHeader } from "@/components/shell/PageHeader";
import styles from "./settings.module.scss";

export const metadata: Metadata = { title: "Settings" };

const SECTIONS = [
  {
    href: "/settings/users",
    title: "Users",
    description: "Invite people, change roles, deactivate and reactivate. Admin only.",
    icon: Users,
  },
  {
    href: "/ai-resources",
    title: "AI Resources",
    description: "What the AI knows about Lumor (replaces Product Facts), plus decks and videos.",
    icon: BookOpenCheck,
  },
  {
    href: "/settings/industries",
    title: "Industries",
    description: "The industry list for companies and account filters. Add, rename or delete.",
    icon: Factory,
  },
  {
    href: "/settings/playbook",
    title: "Playbook Settings",
    description: "Daily targets and cadence guardrails. Everyone reads; Admin edits.",
    icon: SlidersHorizontal,
  },
  {
    href: "/settings/content",
    title: "Content",
    description:
      "Content Library: privacy and booking links, the end screen's questions, default form and mode.",
    icon: Library,
  },
  {
    href: "/settings/connected-apps",
    title: "Connected apps",
    description: "Apps you allowed to use Sales Hub as you (Claude). See and revoke them.",
    icon: PlugZap,
  },
];

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" />
      <div className={styles.grid}>
        {SECTIONS.map(({ href, title, description, icon: Icon }) => (
          <Link key={href} href={href} className={styles.card}>
            <Icon size={20} className={styles.icon} aria-hidden />
            <h2 className={styles.title}>{title}</h2>
            <p className={styles.description}>{description}</p>
          </Link>
        ))}
      </div>
    </>
  );
}
