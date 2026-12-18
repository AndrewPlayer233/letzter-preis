// Reads a willhaben listing page like a careful buyer: the text, how long the seller
// has been a member, how many ads they have, and whether it is still available.
// Names, addresses and contact data on the page are never read out.
import { redactPii } from "../redact.ts";
import { isAllowedHost } from "../browser/chrome.ts";

export type ListingDetail = {
  adId: string;
  /** Description as plain text, without links, e-mails, phone numbers or names. */
  description: string;
  /** YYYY-MM-DD, or null if the page does not say. */
  memberSince: string | null;
  activeAds: number | null;
  isPrivate: boolean;
  paylivery: boolean;
  photoCount: number;
  reserved: boolean;
};

const MAX_DESCRIPTION = 1500;

export function detailUrlFor(url: string): string {
  const u = new URL(url);
  if (u.protocol !== "https:" || !isAllowedHost(u.hostname)) throw new Error("not a willhaben address");
  return u.href;
}

function plainText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

type Attr = { name?: string; values?: string[] };
type Details = {
  id?: string | number;
  advertStatus?: { id?: string; description?: string };
  attributes?: { attribute?: Attr[] };
  advertImageList?: { advertImage?: unknown[] };
  sellerProfileUserData?: { registerDate?: string; activeAdCount?: number; private?: boolean };
  advertisingParameters?: { payliveryEnabled?: string | boolean };
};

export function parseDetail(nextData: unknown): ListingDetail {
  const ad = (nextData as { props?: { pageProps?: { advertDetails?: Details } } })?.props?.pageProps?.advertDetails;
  if (!ad) throw new Error("willhaben page has no listing details");
  const attr = (name: string) => ad.attributes?.attribute?.find((a) => a.name === name)?.values?.[0];
  const seller = ad.sellerProfileUserData;
  const text = redactPii(plainText(attr("DESCRIPTION") ?? "")).text;
  const status = `${ad.advertStatus?.id ?? ""} ${ad.advertStatus?.description ?? ""}`;
  return {
    adId: String(ad.id ?? ""),
    description: text.length > MAX_DESCRIPTION ? `${text.slice(0, MAX_DESCRIPTION - 1)}…` : text,
    memberSince: seller?.registerDate ? seller.registerDate.slice(0, 10) : null,
    activeAds: typeof seller?.activeAdCount === "number" ? seller.activeAdCount : null,
    isPrivate: attr("ISPRIVATE") === "1" || seller?.private === true,
    paylivery: String(ad.advertisingParameters?.payliveryEnabled) === "true",
    photoCount: ad.advertImageList?.advertImage?.length ?? 0,
    reserved: /reserv/i.test(status),
  };
}
