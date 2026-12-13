import Script from "next/script";
import { landingMarkup } from "./markup";

export default function Home() {
  return (
    <>
      {/* display:contents keeps selectors like `main > section` and the fixed #bg canvas working as in the original page. */}
      <div style={{ display: "contents" }} dangerouslySetInnerHTML={{ __html: landingMarkup }} />
      <Script src="/landing/site.js" strategy="afterInteractive" />
    </>
  );
}
