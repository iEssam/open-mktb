"use client";

import { motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { Avatar, Logo } from "@/components/ui";
import { useStore } from "@/lib/store";
import { LocaleSwitcher } from "@/components/shell/LocaleSwitcher";

export function DemoPicker() {
  const t = useTranslations("shell");
  const router = useRouter();
  const members = useStore((s) => s.members);
  const currentUserId = useStore((s) => s.currentUserId);
  const signIn = useStore((s) => s.signIn);

  useEffect(() => {
    if (currentUserId) router.replace("/home");
  }, [currentUserId, router]);

  const groups = [{ title: t("demoChoose"), list: members }];

  return (
    <main className="relative min-h-dvh overflow-hidden">
      <div className="absolute end-4 top-4 z-raised"><LocaleSwitcher /></div>
      <div className="mx-auto flex max-w-4xl flex-col items-center px-4 pt-16 pb-16 text-center sm:pt-24">
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6 }}>
          <Logo size={44} />
        </motion.div>
        <motion.h1
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.08 }}
          className="display mt-10 text-38 sm:text-56"
          style={{ lineHeight: 1.3 }}
        >
          {t.rich("demoTitle", { br: () => <br /> })}
        </motion.h1>
        <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.2 }} className="mt-4 max-w-md text-17 text-muted">
          {t("demoDescription")}
        </motion.p>

        <div className="mt-14 w-full space-y-10">
          {groups.map((g, gi) => (
            <div key={g.title}>
              <div className="eyebrow mb-4 text-muted">{g.title}</div>
              <div className="flex flex-wrap justify-center gap-3">
                {g.list.map((m, i) => (
                  <motion.button
                    key={m.id}
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.25 + gi * 0.15 + i * 0.05 }}
                    whileHover={{ y: -3 }}
                    whileTap={{ scale: 0.97 }}
                    onClick={() => {
                      signIn(m.id);
                    }}
                    className="flex w-[148px] flex-col items-center gap-3 rounded-20 border-[0.5px] border-line-strong bg-surface px-4 py-5 shadow-card transition-colors hover:bg-surface-2"
                  >
                    <Avatar member={m} size={58} />
                    <div>
                      <div className="text-15 font-medium">{m.name}</div>
                      <div className="text-12 text-muted">{m.title}</div>
                    </div>
                  </motion.button>
                ))}
              </div>
            </div>
          ))}
        </div>

        <p className="mt-14 text-12 text-faint">{t("demoStorage")}</p>
      </div>
    </main>
  );
}
