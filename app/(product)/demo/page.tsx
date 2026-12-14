import { notFound } from "next/navigation";
import { DemoPicker } from "@/components/demo/DemoPicker";
import { DEMO_MODE } from "@/lib/mode";

export default function DemoPage() {
  if (!DEMO_MODE) notFound();
  return <DemoPicker />;
}
