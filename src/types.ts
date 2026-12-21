export type ContentFetchStatus = 'pending' | 'done' | 'failed';

export type Category = 'tai_chinh' | 'giai_tri' | 'du_lich';

export interface Article {
  id?: string;
  url: string;
  title: string;
  published_at: string | null;
  source_id: string;
  categories: string[];
  snippet: string;
  full_content: string | null;
  content_fetch_status: ContentFetchStatus;
  fetch_attempts: number;
  created_at?: string;
  updated_at?: string;
}

export interface RssSource {
  id: string;
  name: string;
  url: string;
  defaultCategory: Category;
}

export interface FeedItem {
  link?: string;
  title?: string;
  contentSnippet?: string;
  content?: string;
  isoDate?: string;
}

export type DiscoverySourceName = 'google_trends' | 'youtube' | 'rss' | 'threads' | 'facebook';

export interface RawCandidate {
  keyword: string;
  metric_value: number;
  growth_rate: number | null;
  // Category already known from the source itself (RSS: the article's real
  // `categories`; YouTube: which seed keyword's category produced this
  // candidate) — bypasses matchCategories()'s substring guessing for these.
  knownCategories?: Category[];
  // knownCategories is final: no substring match, no classifier (RSS
  // stories — a headline naming "du lịch" in passing is not travel news).
  categoriesFinal?: boolean;
}

export interface CandidateTopic {
  id?: string;
  source: DiscoverySourceName;
  keyword: string;
  date: string;
  metric_value: number;
  growth_rate: number | null;
  category_hint: string[];
  is_shortlisted: boolean;
  summary?: string | null;
  created_at?: string;
  updated_at?: string;
}

export type DeepCrawlSourceName = 'threads';

export interface TopicSocialData {
  id?: string;
  keyword: string;
  source: DeepCrawlSourceName;
  date: string;
  post_url: string;
  text_content: string;
  like_count: number | null;
  reply_count: number | null;
  repost_count: number | null;
  quote_count: number | null;
  share_count: number | null;
  view_count: number | null;
  posted_at: string | null;
  fetched_at?: string;
}

export type TopicArticleSourceName = 'rss';

export interface TopicArticleData {
  id?: string;
  keyword: string;
  source: TopicArticleSourceName;
  date: string;
  article_url: string;
  article_title: string;
  article_snippet: string;
  fetched_at?: string;
}

export interface FacebookPageData {
  id?: string;
  page_url: string;
  keyword: string;
  category: Category;
  date: string;
  post_url: string;
  text_content: string;
  like_count: number | null;
  comment_count: number | null;
  share_count: number | null;
  posted_at: string | null;
  fetched_at?: string;
}

export interface ThreadsEngagementDaily {
  id?: string;
  date: string;
  keyword: string;
  category: Category | null;
  total_like_count: number;
  total_reply_count: number;
  total_repost_count: number;
  total_quote_count: number;
  total_share_count: number;
  total_view_count: number;
  post_count: number;
  computed_at?: string;
}

export interface FacebookEngagementDaily {
  id?: string;
  date: string;
  category: Category;
  total_like_count: number;
  total_comment_count: number;
  total_share_count: number;
  post_count: number;
  computed_at?: string;
}
