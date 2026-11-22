/* ============================================================================
 * posts.js — 文章索引（搜索 / 筛选 / 数量角标的唯一数据源）
 * 经典脚本（非 ES module），保证 file:// 直接打开也能用，零外部请求。
 * 新增文章：在这里加一条，再复制一篇详情页改内容即可。
 * ========================================================================== */
window.BLOG_POSTS = [
  {
    slug: "two-pointers",
    url: "post-two-pointers.html",
    title: "双指针：从有序数组到滑动窗口",
    category: "algorithms",
    categoryLabel: "算法",
    date: "2026-11-12",
    minutes: 8,
    tags: ["双指针", "滑动窗口", "复杂度分析"],
    excerpt:
      "同一个不变量，三种写法：对撞指针把两数之和从 O(n²) 压到 O(n)，快慢指针在环上追及，滑动窗口把「连续子段」的暴力枚举摊平成线性。"
  },
  {
    slug: "cache-aside",
    url: "post-cache-aside.html",
    title: "缓存旁路：一致性、穿透与雪崩的工程取舍",
    category: "architecture",
    categoryLabel: "架构",
    date: "2026-10-26",
    minutes: 10,
    tags: ["Redis", "缓存一致性", "降级"],
    excerpt:
      "Cache-Aside 看起来只有 get / miss / set 三步，真正难的是删除顺序、并发窗口、热点 key 与雪崩时的兜底策略。"
  },
  {
    slug: "http2",
    url: "post-http2.html",
    title: "HTTP/2 multiplexing 到底解决了什么",
    category: "network",
    categoryLabel: "网络",
    date: "2026-09-18",
    minutes: 7,
    tags: ["HTTP/2", "队头阻塞", "TCP"],
    excerpt:
      "多路复用消掉的是 HTTP 层的队头阻塞，不是 TCP 层的。理解这条边界，才知道为什么 HTTP/3 还要再换一次传输层。"
  },
  {
    slug: "liquid-glass",
    url: "post-ios-glass.html",
    title: "把 Liquid Glass 做进网页：折射、模糊与性能预算",
    category: "tools",
    categoryLabel: "工具",
    date: "2026-08-30",
    minutes: 9,
    tags: ["Liquid Glass", "CSS", "性能预算"],
    excerpt:
      "玻璃质感 = 分层模糊 + 渐变描边 + 指针高光 + 一点点折射。每一层都要花 GPU 预算，所以得先算账再写样式。"
  }
];
