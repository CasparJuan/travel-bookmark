import { createClient } from "@supabase/supabase-js";
import { Bookmark } from "@/lib/types";
import ClientApp from "@/components/ClientApp";

const DEFAULT_GROUP_ID = process.env.LINE_DEFAULT_GROUP_ID || "YOUR_LINE_DEFAULT_GROUP_ID";

async function getBookmarks(): Promise<Bookmark[]> {
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }
  );

  // Supabase / PostgREST 預設一次最多回 1000 筆，超過會被截斷。
  // 用 .range() 分批抓，直到回傳少於一頁為止，全部抓完再回傳。
  const PAGE_SIZE = 1000;
  const all: Bookmark[] = [];
  let from = 0;

  for (;;) {
    const { data, error } = await supabase
      .from("bookmarks")
      .select("*")
      .eq("group_id", DEFAULT_GROUP_ID)
      .order("created_at", { ascending: false })
      .range(from, from + PAGE_SIZE - 1);

    if (error) throw error;
    const page = data || [];
    all.push(...page);
    if (page.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }

  return all;
}

async function getGroupName(): Promise<string> {
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }
  );

  const { data } = await supabase
    .from("groups")
    .select("name")
    .eq("id", DEFAULT_GROUP_ID)
    .single();

  return data?.name || "群組";
}

export const dynamic = "force-dynamic";

export default async function Home() {
  const [bookmarks, groupName] = await Promise.all([
    getBookmarks(),
    getGroupName(),
  ]);

  return <ClientApp initialBookmarks={bookmarks} groupName={groupName} />;
}
