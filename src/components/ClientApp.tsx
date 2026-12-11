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
  const [viewMode, setViewMode] = useState<"all" | "branches">("all");
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const PAGE_SIZE = 50;

  // 篩選條件一變，回到第 1 頁
  useEffect(() => {
    setPage(1);
  }, [filters.city, filters.district, filters.placeType, filters.search, viewMode]);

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

  // 分店資料夾：同名出現不只一次的，收進同一個資料夾，依縣市行政區排
  const normalizeTitle = (s?: string | null) =>
    (s || "")
      .normalize("NFKC")
      .toLowerCase()
      .replace(/臺/g, "台")
      .replace(/[\s\-_・·,，.。()（）\[\]【】/／|｜:：;；'"]+/g, "");
  // 資料夾名稱 = 店名去掉分店名，例：THE春 板橋店 → THE春、同樂食鍋（竹北自強店）→ 同樂食鍋
  const stripBranchName = (raw?: string | null) => {
    if (!raw) return "";
    let s = raw.trim();
    s = s.replace(/[（(【\[][^）)】\]]*(店|分店)[^）)】\]]*[）)】\]]/g, "");
    s = s.replace(/[\s\-–—|｜·・]+[^\s\-–—|｜·・]{1,12}(分店|旗艦店|本店|店)$/u, "");
    s = s.replace(/[^\s]{2,}(分店)$/u, "");
    return s.trim() || raw.trim();
  };
  const branchMap = new Map<string, Bookmark[]>();
  for (const b of filtered) {
    const base = stripBranchName(b.title);
    const key = normalizeTitle(base);
    if (!key || key === normalizeTitle("店名未載明於文案")) continue;
    const arr = branchMap.get(key) || [];
    arr.push(b);
    branchMap.set(key, arr);
  }
  const branchGroups = Array.from(branchMap.entries())
    .filter(([, items]) => items.length > 1)
    .map(([key, items]) => ({
      key,
      title: stripBranchName(items[0].title) || "未命名",
      items: [...items].sort((a, b) =>
        `${a.city || ""}${a.district || ""}`.localeCompare(
          `${b.city || ""}${b.district || ""}`,
          "zh-Hant"
        )
      ),
    }))
    .sort(
      (a, b) =>
        b.items.length - a.items.length ||
        a.title.localeCompare(b.title, "zh-Hant")
    );

  const totalItems =
    viewMode === "branches" ? branchGroups.length : filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const paged = filtered.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE
  );
  const pagedGroups = branchGroups.slice(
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

      {/* View mode: 全部收藏 / 分店資料夾 */}
      <div className="px-4 pt-4 flex gap-2">
        <button
          onClick={() => setViewMode("all")}
          className={`px-4 py-1.5 rounded-full text-sm font-medium ${
            viewMode === "all"
              ? "bg-primary text-primary-fg"
              : "bg-card border border-border"
          }`}
        >
          全部收藏
        </button>
        <button
          onClick={() => setViewMode("branches")}
          className={`px-4 py-1.5 rounded-full text-sm font-medium ${
            viewMode === "branches"
              ? "bg-primary text-primary-fg"
              : "bg-card border border-border"
          }`}
        >
          📁 分店資料夾（{branchGroups.length}）
        </button>
      </div>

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
          {viewMode === "branches"
            ? `${branchGroups.length} 個分店資料夾`
            : `${filtered.length} 筆收藏`}
          {filters.city && ` · ${filters.city}`}
          {filters.district && ` ${filters.district}`}
          {totalPages > 1 && ` · 第 ${currentPage} / ${totalPages} 頁`}
        </p>
      </div>

      {/* Branch folders */}
      {viewMode === "branches" && (
        <div className="px-4 space-y-3 pt-2">
          {pagedGroups.length === 0 ? (
            <div className="text-center py-16 text-muted">
              <div className="text-4xl mb-3">📁</div>
              <p>沒有分店資料夾</p>
            </div>
          ) : (
            pagedGroups.map((group) => (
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
                  <div className="px-4 pb-4 space-y-2">
                    {group.items.map((b) => (
                      <div
                        key={b.id}
                        className="flex items-center justify-between gap-2 border-t border-border pt-2"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium truncate">
                            {b.title || "未命名"}
                          </p>
                          <p className="text-xs text-muted">
                            {[b.city, b.district].filter(Boolean).join(" ") ||
                              "地區未明"}
                          </p>
                        </div>
                        <div className="flex gap-3 shrink-0">
                          <a
                            href={b.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-primary text-sm font-medium"
                          >
                            原始貼文
                          </a>
                          <a
                            href={`https://www.google.com/maps/search/${encodeURIComponent(
                              [b.title, b.city, b.district]
                                .filter(Boolean)
                                .join(" ")
                            )}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-green-600 text-sm font-medium"
                          >
                            Maps
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* Bookmark List */}
      {viewMode === "all" && (
      <div className="px-4 space-y-3 pt-2">
        {filtered.length === 0 ? (
          <div className="text-center py-16 text-muted">
            <div className="text-4xl mb-3">🗺️</div>
            <p>還沒有收藏</p>
            <p className="text-sm mt-1">用 LINE Bot 傳連結開始收藏！</p>
          </div>
        ) : (
          paged.map((bookmark) => (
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
          ))
        )}
      </div>
      )}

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
