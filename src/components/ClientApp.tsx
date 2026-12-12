"use client";

import { useState, useEffect } from "react";
import { createClient } from "@supabase/supabase-js";
import { Bookmark } from "@/lib/types";
import { CITIES, PlaceType, PLACE_TYPE_LABELS } from "@/lib/types";
import { platformEmoji, placeTypeEmoji } from "@/lib/utils";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }
);

const PLATFORM_LABELS: Record<string, string> = {
  instagram: "Instagram",
  xiaohongshu: "小紅書",
  youtube: "YouTube",
  tiktok: "TikTok",
  other: "其他",
};

interface Props {
  initialBookmarks: Bookmark[];
  groupName: string;
}

export default function ClientApp({ initialBookmarks, groupName }: Props) {
  const [bookmarks, setBookmarks] = useState(initialBookmarks);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({ title: "", city: "", place_type: "" });
  const [filters, setFilters] = useState({
    city: "",
    district: "",
    placeType: "",
    search: "",
  });
  const [page, setPage] = useState(1);
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const PAGE_SIZE = 50;

  // 篩選條件一變，回到第 1 頁
  useEffect(() => {
    setPage(1);
  }, [filters.city, filters.district, filters.placeType, filters.search]);

  const districts = filters.city ? CITIES[filters.city] || [] : [];

  const handleDelete = async (id: string) => {
    if (!confirm("確定要刪除這筆收藏嗎？")) return;
    await supabase.from("bookmarks").delete().eq("id", id);
    setBookmarks((prev) => prev.filter((b) => b.id !== id));
  };

  const handleToggleVisited = async (id: string, visited: boolean) => {
    await supabase.from("bookmarks").update({ visited }).eq("id", id);
    setBookmarks((prev) => prev.map((b) => (b.id === id ? { ...b, visited } : b)));
  };

  const handleReEnrich = async (id: string) => {
    await supabase.from("bookmarks").update({ enriched_at: null, confidence: null }).eq("id", id);
    setBookmarks((prev) => prev.map((b) => (b.id === id ? { ...b, enriched_at: null, confidence: null } : b)));
  };

  const startEdit = (b: Bookmark) => {
    setEditingId(b.id);
    setEditForm({ title: b.title || "", city: b.city || "", place_type: b.place_type || "" });
  };

  const saveEdit = async (id: string) => {
    const updates: Record<string, string | null> = {
      title: editForm.title || null,
      city: editForm.city || null,
      place_type: editForm.place_type || null,
    };
    await supabase.from("bookmarks").update(updates).eq("id", id);
    setBookmarks((prev) => prev.map((b) => (b.id === id ? { ...b, ...updates } : b)));
    setEditingId(null);
  };

  const filtered = bookmarks.filter((b) => {
    if (filters.city && b.city !== filters.city) return false;
    if (filters.district && b.district !== filters.district) return false;
    if (filters.placeType && b.place_type !== filters.placeType) return false;
    if (filters.search) {
      const q = filters.search.toLowerCase();
      const match =
        b.title?.toLowerCase().includes(q) ||
        b.tags?.some((t) => t.toLowerCase().includes(q)) ||
        b.description?.toLowerCase().includes(q);
      if (!match) return false;
    }
    return true;
  });

  // 分店資料夾：同品牌多家分店收進同一個資料夾，依縣市行政區排
  const normalizeTitle = (s?: string | null) =>
    (s || "")
      .normalize("NFKC")
      .toLowerCase()
      .replace(/臺/g, "台")
      .replace(/[\s\-_・·,，.。()（）\[\]【】/／|｜:：;；'"!！?？~～#＃@＠]+/g, "");
  // 資料夾名稱 = 店名去掉分店名，例：嗑肉石鍋-竹北莊敬店、嗑肉石鍋文賢店 → 資料夾「嗑肉石鍋」
  const stripBranchName = (raw?: string | null) => {
    if (!raw) return "";
    let s = raw.trim();
    s = s.replace(/[（(【\[][^）)】\]]*(店|分店|門市)[^）)】\]]*[）)】\]]/g, "");
    s = s.replace(/[\s\-–—|｜·・]+[^\s\-–—|｜·・]{1,12}(分店|旗艦店|本店|門市|店)$/u, "");
    // 沒分隔符號直接接分店名：嗑肉石鍋文賢店 → 嗑肉石鍋（去掉最後 2 字 + 店）
    if (/門市$/.test(s) && s.length > 5) s = s.slice(0, -4);
    else if (/店$/.test(s) && s.length > 5) s = s.slice(0, -3);
    return s.trim() || raw.trim();
  };
  const commonPrefix = (a: string, b: string) => {
    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    return a.slice(0, i).replace(/[\s\-–—|｜·・]+$/, "");
  };
  // 分店標記：以店/門市結尾，或括號裡有店/門市，例：星巴克花蓮貨櫃屋門市、今鶴義式料理 Jinher（逢甲店）
  const hasBranchMarker = (raw?: string | null) => {
    const s = (raw || "").trim();
    return (
      /(分店|旗艦店|門市|店)[）)】\]]?$/.test(s) ||
      /[（(【\[][^）)】\]]*(店|門市)/.test(s)
    );
  };
  // 同品牌分店分組。舊邏輯只認「去掉分店名後同名」或「都以店結尾且共同前綴>=3」，
  // 漏掉門市結尾、括號分店、無店後綴的本店（旭集 vs 旭集竹北店），那些卡片就留在資料夾外重複顯示。
  const branchCandidates = filtered.filter(
    (b) =>
      b.title &&
      normalizeTitle(b.title) !== normalizeTitle("店名未載明於文案")
  );
  const parent = branchCandidates.map((_, i) => i);
  const find = (x: number): number =>
    parent[x] === x ? x : (parent[x] = find(parent[x]));
  const union = (a: number, b: number) => {
    parent[find(a)] = find(b);
  };
  const bases = branchCandidates.map((b) =>
    normalizeTitle(stripBranchName(b.title))
  );
  const norms = branchCandidates.map((b) => normalizeTitle(b.title));
  const byStripped = new Map<string, number>();
  bases.forEach((key, i) => {
    if (key.length < 2) return;
    if (byStripped.has(key)) union(i, byStripped.get(key)!);
    else byStripped.set(key, i);
  });
  // 只比開頭相同的，避免 7 千筆兩兩比對
  const buckets = new Map<string, number[]>();
  norms.forEach((n, i) => {
    const k = n.slice(0, 2);
    const arr = buckets.get(k) || [];
    arr.push(i);
    buckets.set(k, arr);
  });
  for (const idxs of buckets.values()) {
    for (let ii = 0; ii < idxs.length; ii++) {
      for (let jj = ii + 1; jj < idxs.length; jj++) {
        const i = idxs[ii];
        const j = idxs[jj];
        if (find(i) === find(j)) continue;
        const ba = bases[i];
        const bb = bases[j];
        const [short, long, longIdx] =
          ba.length <= bb.length ? [ba, bb, j] : [bb, ba, i];
        // 一邊的店名是另一邊的開頭，且長的那邊帶分店標記（或只多 2 字）
        if (
          short.length >= 3 &&
          long.startsWith(short) &&
          (hasBranchMarker(branchCandidates[longIdx].title) ||
            long.length - short.length <= 2)
        ) {
          union(i, j);
          continue;
        }
        // 共同前綴夠長，且兩邊都有分店標記（或前綴 >= 6），避免 Cafe、日月潭這類泛稱誤併
        const prefix = commonPrefix(norms[i], norms[j]);
        if (
          prefix.length >= 4 &&
          ((hasBranchMarker(branchCandidates[i].title) &&
            hasBranchMarker(branchCandidates[j].title)) ||
            prefix.length >= 6)
        ) {
          union(i, j);
        }
      }
    }
  }
  const groupsMap = new Map<number, Bookmark[]>();
  branchCandidates.forEach((b, i) => {
    const root = find(i);
    const arr = groupsMap.get(root) || [];
    arr.push(b);
    groupsMap.set(root, arr);
  });
  const branchGroups = Array.from(groupsMap.entries())
    .filter(([, items]) => items.length > 1)
    .map(([root, items]) => {
      // 資料夾名取最短的去分店名店名（多半就是品牌名），太短時退回共同前綴
      const stripped = items
        .map((b) => stripBranchName(b.title))
        .sort((a, b) => a.length - b.length);
      let title = stripped[0];
      if (normalizeTitle(title).length < 2) {
        title = stripped[stripped.length - 1];
        for (const b of items) {
          title = commonPrefix(title, stripBranchName(b.title)) || title;
        }
      }
      return {
        // key 必須唯一：舊版只用店名，不同資料夾會碰撞（實測 m、t、墨竹亭），
        // seenGroups 會誤判已顯示、React key 也重複，造成資料夾外重複/消失
        key: `branch-${root}-${items[0].id}`,
        title: title || "未命名",
        items: [...items].sort((a, b) =>
          `${a.city || ""}${a.district || ""}`.localeCompare(
            `${b.city || ""}${b.district || ""}`,
            "zh-Hant"
          )
        ),
      };
    })
    .sort(
      (a, b) =>
        b.items.length - a.items.length ||
        a.title.localeCompare(b.title, "zh-Hant")
    );

  // 全部收藏裡，多家分店用一個資料夾取代，已進資料夾的卡片絕不在外面重複顯示
  const branchByBookmarkId = new Map<string, (typeof branchGroups)[number]>();
  for (const g of branchGroups) {
    for (const b of g.items) {
      if (!branchByBookmarkId.has(b.id)) branchByBookmarkId.set(b.id, g);
    }
  }
  const seenGroups = new Set<string>();
  type DisplayItem =
    | { kind: "single"; bookmark: Bookmark }
    | { kind: "folder"; group: (typeof branchGroups)[number] };
  const displayItems: DisplayItem[] = [];
  for (const b of filtered) {
    const group = branchByBookmarkId.get(b.id);
    if (group) {
      if (!seenGroups.has(group.key)) {
        seenGroups.add(group.key);
        displayItems.push({ kind: "folder", group });
      }
    } else {
      displayItems.push({ kind: "single", bookmark: b });
    }
  }
  const totalItems = displayItems.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pagedItems = displayItems.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE
  );

  const goToPage = (p: number) => {
    const next = Math.min(Math.max(1, p), totalPages);
    setPage(next);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // 頁碼只顯示目前頁附近，避免幾百頁全擠在一起
  const pageNumbers: number[] = [];
  for (
    let p = Math.max(1, currentPage - 2);
    p <= Math.min(totalPages, currentPage + 2);
    p++
  ) {
    pageNumbers.push(p);
  }

  const renderCard = (bookmark: Bookmark) => (
            <div key={bookmark.id} className="border border-border rounded-2xl overflow-hidden bg-card">
              <div className="p-4 space-y-2">
                {editingId === bookmark.id ? (
                  /* Edit Mode */
                  <div className="space-y-3">
                    <input
                      type="text"
                      value={editForm.title}
                      onChange={(e) => setEditForm({ ...editForm, title: e.target.value })}
                      placeholder="名稱"
                      className="w-full px-3 py-2 rounded-lg border border-border bg-white text-sm"
                    />
                    <select
                      value={editForm.city}
                      onChange={(e) => setEditForm({ ...editForm, city: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-border bg-white text-sm"
                    >
                      <option value="">選擇縣市</option>
                      {Object.keys(CITIES).map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                    <select
                      value={editForm.place_type}
                      onChange={(e) => setEditForm({ ...editForm, place_type: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-border bg-white text-sm"
                    >
                      <option value="">選擇類型</option>
                      {(Object.entries(PLACE_TYPE_LABELS) as [PlaceType, string][]).map(([key, label]) => (
                        <option key={key} value={key}>{label}</option>
                      ))}
                    </select>
                    <div className="flex gap-2">
                      <button
                        onClick={() => saveEdit(bookmark.id)}
                        className="px-4 py-1.5 bg-primary text-white rounded-lg text-sm font-medium"
                      >
                        儲存
                      </button>
                      <button
                        onClick={() => setEditingId(null)}
                        className="px-4 py-1.5 border border-border rounded-lg text-sm text-muted"
                      >
                        取消
                      </button>
                    </div>
                  </div>
                ) : (
                  /* View Mode */
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1 min-w-0">
                        <h3 className="font-semibold text-base truncate">
                          {placeTypeEmoji(bookmark.place_type)}{" "}
                          {bookmark.title || "未命名收藏"}
                        </h3>
                        <p className="text-sm text-muted flex items-center gap-1 mt-0.5">
                          {platformEmoji(bookmark.platform)}{" "}
                          {PLATFORM_LABELS[bookmark.platform] || "其他"}
                          {bookmark.city && (
                            <>
                              <span className="mx-1">·</span>
                              {bookmark.city}
                              {bookmark.district && ` ${bookmark.district}`}
                            </>
                          )}
                        </p>
                      </div>
                      <button
                        onClick={() => handleToggleVisited(bookmark.id, !bookmark.visited)}
                        className={`text-2xl ${bookmark.visited ? "opacity-100" : "opacity-30"}`}
                      >
                        ✅
                      </button>
                    </div>

                    {bookmark.tags && bookmark.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {bookmark.tags.filter(t => t !== "疑似重複").map((tag) => (
                          <span key={tag} className="px-2 py-0.5 bg-orange-50 text-orange-600 rounded-full text-xs">
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}

                    {bookmark.place_type && (
                      <span className="inline-block px-2 py-0.5 bg-stone-100 rounded-full text-xs text-muted">
                        {PLACE_TYPE_LABELS[bookmark.place_type as PlaceType] || bookmark.place_type}
                      </span>
                    )}

                    <div className="flex gap-3 mt-1">
                      <a
                        href={bookmark.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-primary text-sm font-medium"
                      >
                        查看原始貼文 →
                      </a>
                      {(bookmark.title || bookmark.city) && (
                        <a
                          href={`https://www.google.com/maps/search/${encodeURIComponent([bookmark.title, bookmark.city, bookmark.district].filter(Boolean).join(" "))}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-green-600 text-sm font-medium"
                        >
                          📍 Google Maps
                        </a>
                      )}
                    </div>

                    {bookmark.tags?.includes("疑似重複") && (
                      <span className="inline-block px-2 py-0.5 bg-red-50 text-red-600 rounded-full text-xs font-medium">
                        ⚠️ 疑似重複收藏，請確認是否為同一家店
                      </span>
                    )}
                    {bookmark.confidence !== null && bookmark.confidence < 0.7 && (
                      <span className="inline-block px-2 py-0.5 bg-amber-50 text-amber-600 rounded-full text-xs">
                        ⚠️ 自動辨識信心偏低，建議確認
                      </span>
                    )}
                    {bookmark.enriched_at === null && (
                      <span className="inline-block px-2 py-0.5 bg-blue-50 text-blue-500 rounded-full text-xs">
                        🔄 等待自動辨識中...
                      </span>
                    )}

                    <div className="flex gap-3 pt-2 border-t border-border">
                      <button
                        onClick={() => startEdit(bookmark)}
                        className="text-sm text-primary font-medium"
                      >
                        ✏️ 編輯
                      </button>
                      <button
                        onClick={() => handleReEnrich(bookmark.id)}
                        className="text-sm text-blue-500 font-medium"
                      >
                        🔄 重新辨識
                      </button>
                      <button
                        onClick={() => handleDelete(bookmark.id)}
                        className="text-sm text-red-500 font-medium"
                      >
                        🗑️ 刪除
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
  );

  return (
    <div className="max-w-lg mx-auto pb-24">
      {/* Header */}
      <header className="sticky top-0 z-40 bg-stone-50/90 backdrop-blur-lg border-b border-border px-4 py-3">
        <div className="flex items-center justify-between">
          <h1 className="text-lg font-bold">📍 旅遊收藏</h1>
          <span className="text-sm px-3 py-1 rounded-full bg-card border border-border">
            👥 {groupName}
          </span>
        </div>
      </header>

      {/* Filters */}
      <div className="px-4 pt-4 space-y-3">
        <input
          type="text"
          placeholder="搜尋名稱或標籤..."
          value={filters.search}
          onChange={(e) => setFilters({ ...filters, search: e.target.value })}
          className="w-full px-3 py-2 rounded-xl border border-border bg-card text-sm outline-none focus:ring-2 focus:ring-primary"
        />
        <div className="flex gap-2 overflow-x-auto pb-1">
          <select
            value={filters.city}
            onChange={(e) => setFilters({ ...filters, city: e.target.value, district: "" })}
            className="px-3 py-1.5 rounded-full border border-border bg-card text-sm shrink-0"
          >
            <option value="">所有縣市</option>
            {Object.keys(CITIES).map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>

          {filters.city && districts.length > 0 && (
            <select
              value={filters.district}
              onChange={(e) => setFilters({ ...filters, district: e.target.value })}
              className="px-3 py-1.5 rounded-full border border-border bg-card text-sm shrink-0"
            >
              <option value="">所有區域</option>
              {districts.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          )}

          <select
            value={filters.placeType}
            onChange={(e) => setFilters({ ...filters, placeType: e.target.value })}
            className="px-3 py-1.5 rounded-full border border-border bg-card text-sm shrink-0"
          >
            <option value="">所有類型</option>
            {(Object.entries(PLACE_TYPE_LABELS) as [PlaceType, string][]).map(([key, label]) => (
              <option key={key} value={key}>{label}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Stats */}
      <div className="px-4 pt-3 pb-1">
        <p className="text-sm text-muted">
          {filtered.length} 筆收藏
          {branchGroups.length > 0 &&
            ` · ${branchGroups.length} 個分店資料夾`}
          {filters.city && ` · ${filters.city}`}
          {filters.district && ` ${filters.district}`}
          {totalPages > 1 && ` · 第 ${currentPage} / ${totalPages} 頁`}
        </p>
      </div>

      {/* Bookmark List: 多家分店用資料夾取代 */}
      <div className="px-4 space-y-3 pt-2">
        {displayItems.length === 0 ? (
          <div className="text-center py-16 text-muted">
            <div className="text-4xl mb-3">🗺️</div>
            <p>還沒有收藏</p>
            <p className="text-sm mt-1">用 LINE Bot 傳連結開始收藏！</p>
          </div>
        ) : (
          pagedItems.map((item) =>
            item.kind === "folder" ? (
              (() => {
                const group = item.group;
                return (
              <div
                key={group.key}
                className="border border-border rounded-2xl overflow-hidden bg-card"
              >
                <button
                  onClick={() =>
                    setOpenGroup(openGroup === group.key ? null : group.key)
                  }
                  className="w-full flex items-center justify-between p-4 text-left"
                >
                  <span className="font-semibold text-base">
                    📁 {group.title}
                  </span>
                  <span className="text-sm text-muted">
                    {group.items.length} 間分店{" "}
                    {openGroup === group.key ? "▲" : "▼"}
                  </span>
                </button>
                {openGroup === group.key && (
                  <div className="px-3 pb-3 space-y-3">
                    {group.items.map((b) => renderCard(b))}
                  </div>
                )}
              </div>
                );
              })()
            ) : (
              renderCard(item.bookmark)
            )
          )
        )}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-2 px-4 py-6 flex-wrap">
          <button
            onClick={() => goToPage(currentPage - 1)}
            disabled={currentPage <= 1}
            className="px-3 py-1.5 rounded-full border border-border bg-card text-sm disabled:opacity-40"
          >
            上一頁
          </button>
          {pageNumbers[0] > 1 && (
            <>
              <button
                onClick={() => goToPage(1)}
                className="px-3 py-1.5 rounded-full border border-border bg-card text-sm"
              >
                1
              </button>
              <span className="text-muted text-sm">…</span>
            </>
          )}
          {pageNumbers.map((p) => (
            <button
              key={p}
              onClick={() => goToPage(p)}
              className={`px-3 py-1.5 rounded-full text-sm ${
                p === currentPage
                  ? "bg-primary text-primary-fg font-semibold"
                  : "border border-border bg-card"
              }`}
            >
              {p}
            </button>
          ))}
          {pageNumbers[pageNumbers.length - 1] < totalPages && (
            <>
              <span className="text-muted text-sm">…</span>
              <button
                onClick={() => goToPage(totalPages)}
                className="px-3 py-1.5 rounded-full border border-border bg-card text-sm"
              >
                {totalPages}
              </button>
            </>
          )}
          <button
            onClick={() => goToPage(currentPage + 1)}
            disabled={currentPage >= totalPages}
            className="px-3 py-1.5 rounded-full border border-border bg-card text-sm disabled:opacity-40"
          >
            下一頁
          </button>
        </div>
      )}
    </div>
  );
}
