import { NextIntlClientProvider } from "next-intl";
import { ProductRuntime } from "@/components/shell/ProductRuntime";

export default function ProductLayout({ children }: { children: React.ReactNode }) {
  return <NextIntlClientProvider><ProductRuntime>{children}</ProductRuntime></NextIntlClientProvider>;
}
