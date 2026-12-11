// 重複收藏檢查：存進 Supabase 之前先查，查到就擋掉並顯示「這個存過了」。
// 判斷規則：
// 1. 連結正規化後相同（去掉 igsh 等追蹤參數、#fragment、結尾斜線）→ 重複
// 2. 店名正規化後相同，且縣市/行政區相同（或其中一邊沒填）→ 重複
// 店名相同但縣市/行政區都不同 → 視為分店，不擋。

export interface DuplicateCandidate {
url: string;
title?: string | null;
city?: string | null;
district?: string | null;
}

export interface ExistingBookmark {
id: string;
url: string;
title: string | null;
city: string | null;
district: string | null;
created_at?: string;
}

const TRACKING_PARAMS = [
"igsh", "igshid", "fbclid", "gclid", "utm_source", "utm_medium",
"utm_campaign", "utm_term", "utm_content", "share_id", "ref",
];

export function normalizeUrl(raw: string): string {
try {
const u = new URL(raw.trim());
u.hash = "";
for (const p of TRACKING_PARAMS) u.searchParams.delete(p);
u.hostname = u.hostname.replace(/^www\./, "").toLowerCase();
let path = u.pathname.replace(/\/+$/, "");
if (!path) path = "/";
const query = u.searchParams.toString();
return `${u.protocol}//${u.hostname}${path}${query? `?${query}`: ""}`;
} catch {
return raw.trim();
}
}

export function normalizeTitle(raw?: string | null): string {
if (!raw) return "";
return raw
.normalize("NFKC")
.toLowerCase()
.replace(/臺/g, "台")
.replace(/[\s\-_・·,，.。()（）\[\]/／|｜:：;；'"’‘“”]+/g, "");
}

function samePlace(a?: string | null, b?: string | null): boolean {
if (!a ||!b) return true; // 其中一邊沒填，不用地區排除
return normalizeTitle(a) === normalizeTitle(b);
}

export function isDuplicate(
candidate: DuplicateCandidate,
existing: ExistingBookmark
): boolean {
if (normalizeUrl(candidate.url) === normalizeUrl(existing.url)) return true;

const candidateTitle = normalizeTitle(candidate.title);
const existingTitle = normalizeTitle(existing.title);
if (!candidateTitle || candidateTitle!== existingTitle) return false;

return (
samePlace(candidate.city, existing.city) &&
samePlace(candidate.district, existing.district)
);
}

// supabase client 型別用 any，避免 web / server 兩種 client 型別不一致
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function findDuplicate(
// eslint-disable-next-line @typescript-eslint/no-explicit-any
supabase: any,
groupId: string,
candidate: DuplicateCandidate
): Promise<ExistingBookmark | null> {
const cleanUrl = normalizeUrl(candidate.url);

// 先查連結（正規化前後都查，舊資料可能帶追蹤參數）
const { data: byUrl} = await supabase
.from("bookmarks")
.select("id,url,title,city,district,created_at")
.eq("group_id", groupId)
.in("url", [candidate.url.trim(), cleanUrl, `${cleanUrl}/`])
.limit(1);
if (byUrl && byUrl.length > 0) return byUrl[0] as ExistingBookmark;

// 再查店名：同名才可能是同一間，不同連結介紹同一間也擋
const title = candidate.title?.trim();
if (!title) return null;

let query = supabase
.from("bookmarks")
.select("id,url,title,city,district,created_at")
.eq("group_id", groupId)
.ilike("title", title);
if (candidate.city) query = query.eq("city", candidate.city);
if (candidate.district) query = query.eq("district", candidate.district);

const { data: byTitle} = await query.limit(20);
if (!byTitle) return null;

for (const row of byTitle as ExistingBookmark[]) {
if (isDuplicate(candidate, row)) return row;
}
return null;
}

export function duplicateMessage(existing: ExistingBookmark): string {
const place = [existing.city, existing.district].filter(Boolean).join(" ");
return `這個存過了：${existing.title || "未命名"}${place? `（${place}）`: ""}`;
}
