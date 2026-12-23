import { permanentRedirect } from "next/navigation";

/** Old path: study materials live at /study-materials (308 permanent redirect). */
export default function Page() {
  permanentRedirect("/study-materials");
}
